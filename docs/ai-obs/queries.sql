-- AI OBS 即時分析 — 唯讀查詢集
-- 連線: AI_OBS_DATABASE_URL (.env.local)
--   postgresql://ai_obs.ncxbezbplynwczeiqohj:<密碼>@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres
-- 帳號: ai_obs (SELECT only + BYPASSRLS, 無任何寫權限)
-- 用法: 先用 Q0 找 race_id, 其餘 query 把 :race_id 換成該 id (psql 用 -v race_id=123)

-- Q0 找當天啟用場次 → 取 race_id
select id, title, event_at, location
from site_races
where status = '啟用'
  and event_at::date = current_date
order by event_at;

-- Q1 即時排行榜 (OBS 主畫面)
select rank, category_rank, bib, rider_name, team_name,
       category, age_group, gender,
       finish_time, gap_text, gap_seconds, speed_kmh, laps, points, status
from race_results
where race_id = :race_id
order by rank nulls last;

-- Q2 賽事背景 (AI 講評上下文)
select title, event_at, location, distance_km, elevation_m,
       host_unit, route_text, categories, summary
from site_races
where id = :race_id;

-- Q3 報名名單 + 車手 (號碼布對人)
select s.bib_number, s.category, s.status,
       m.display_name, m.nickname, m.gender, m.birthday
from race_signups s
left join members m on m.id = s.member_id
where s.race_id = :race_id
order by s.bib_number;

-- Q4 分組規則
select code, name, distance_km, elevation_gain_m, start_time, cutoff_minutes
from race_divisions
where race_id = :race_id
order by sort_order;

-- Q5 變更偵測 (輪詢: 值變了才重撈 Q1)
select count(*) as n, max(id) as max_id
from race_results
where race_id = :race_id;
