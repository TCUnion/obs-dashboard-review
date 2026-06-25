# AI OBS 即時分析 — 資料存取說明

給 AI agent 讀。目標：賽事直播時，從資料庫即時撈排行榜/車手/賽事背景，做語音講評與畫面分析。

## 1. 連線

唯讀帳號 `ai_obs`：**只有 SELECT，無寫入權限**，BYPASSRLS（能讀全表，含未公開場次）。

連線字串在環境變數 `AI_OBS_DATABASE_URL`（PostgreSQL，Supabase pooler）：

```
postgresql://ai_obs.ncxbezbplynwczeiqohj:<密碼>@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres
```

- 任何 `insert/update/delete` 都會被 DB 擋下回 `permission denied` — 安全，放心連。
- 從程式連（node `pg` / python `psycopg`）皆可；務必用 **parametrized query**（`$1`），勿字串拼接，防注入。

## 2. 資料模型（核心三表）

### `site_races` — 賽事主檔（一場一列）
| 欄位 | 說明 |
|------|------|
| `id` | 賽事 ID（其餘表的 `race_id` 指向這裡）|
| `title` | 賽事名稱 |
| `event_at` | 開賽時間（timestamptz）|
| `status` | `啟用` / `停用` / `暫存`；對外可見＝`啟用` |
| `location` | 地點 |
| `distance_km` `elevation_m` | 距離(km) / 總爬升(m) |
| `host_unit` `co_host_unit` `operator_unit` | 主辦/協辦/承辦 |
| `route_text` `route_url` | 路線說明 / 連結 |
| `categories` | jsonb，分組設定 |
| `summary` `intro_text` `description` | 簡介/說明 |

### `race_results` — 成績與排名（一車手一列）
| 欄位 | 說明 |
|------|------|
| `race_id` | 所屬賽事 |
| `rank` | 總排名（可能 null＝未完賽/DNF）|
| `category_rank` | 分組排名 |
| `category` `age_group` `gender` | 組別 / 年齡組 / 性別 |
| `bib` | 號碼布 |
| `rider_name` `team_name` | 車手 / 車隊 |
| `finish_time` | 完成時間字串（如 `02:31:23.148`）|
| `finish_time_seconds` | 完成時間（秒，整數，排序/計算用）|
| `gap_text` `gap_seconds` | 與第一名差距（文字/秒）|
| `speed_kmh` | 平均時速 |
| `laps` | 圈數 |
| `points` | 積分 |
| `status` | 完賽狀態（DNF/DNS 等，依資料）|
| `member_id` | 綁定的會員 ID（可能 null）|

> 注意：`race_results` **無 `updated_at`**。偵測新成績用 `count(*)` / `max(id)`（見 §4）。

### `race_signups` — 報名名單（一報名一列）
| 欄位 | 說明 |
|------|------|
| `race_id` | 賽事 |
| `member_id` | 會員 ID → join `members` |
| `bib_number` | 號碼布 |
| `category` | 報名組別 |
| `status` | 報名狀態 |

### 輔助表
- `members`：`id, display_name, nickname, gender, birthday`（**含 PII，birthday 慎用**）
- `race_divisions`：分組規則 `code, name, distance_km, elevation_gain_m, start_time, cutoff_minutes`
- `race_age_groups`：年齡組 `key, name, gender, min_age, max_age`
- `race_team_results` / `race_series` / `race_series_standings`：團體賽 / 系列賽積分
- `v_race_result_counts`：各賽事成績筆數統計（view）

## 3. 標準查詢

完整版見同目錄 `ai-obs-queries.sql`。摘要：

**找當天場次 → 取 race_id**
```sql
select id, title, event_at, location
from site_races
where status = '啟用' and event_at::date = current_date
order by event_at;
```

**即時排行榜（主畫面）**
```sql
select rank, category_rank, bib, rider_name, team_name,
       category, age_group, gender,
       finish_time, gap_text, gap_seconds, speed_kmh, laps, points, status
from race_results
where race_id = $1
order by rank nulls last;
```

**賽事背景（講評上下文）**
```sql
select title, event_at, location, distance_km, elevation_m,
       host_unit, route_text, categories, summary
from site_races where id = $1;
```

**報名名單 + 車手（號碼布對人）**
```sql
select s.bib_number, s.category, s.status,
       m.display_name, m.nickname, m.gender, m.birthday
from race_signups s
left join members m on m.id = s.member_id
where s.race_id = $1
order by s.bib_number;
```

**分組規則**
```sql
select code, name, distance_km, elevation_gain_m, start_time, cutoff_minutes
from race_divisions where race_id = $1 order by sort_order;
```

## 4. 即時輪詢策略

`race_results` 無 updated_at。直播時這樣做：

1. 每 2–5 秒跑一次變更偵測：
   ```sql
   select count(*) as n, max(id) as max_id
   from race_results where race_id = $1;
   ```
2. `n` 或 `max_id` 與上次不同 → 重撈排行榜 query。沒變就跳過，省查詢。
3. 單場資料量小（百位數列），整表重撈成本低，不必做差異 diff。

## 5. 注意事項

- 連線 user 名稱**必須帶 project ref**：`ai_obs.ncxbezbplynwczeiqohj`（Supabase pooler 規定）。
- 密碼若含特殊字元，放進連線字串要 URL-encode。
- `members.birthday` 等 PII：講評時勿公開唸出生日；只用 `display_name` / `nickname`。
- 此帳號讀得到未公開（`停用`/`暫存`）場次；直播只查 `啟用` 場次即可。
- 收回權限（管理員端）：`alter role ai_obs nobypassrls;` 或 `drop owned by ai_obs; drop role ai_obs;`
