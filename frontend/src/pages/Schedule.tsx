import type { ReactNode } from "react";
import { PageHeader } from "../components/PageHeader";

interface ScheduleProps {
  onNavigate(page: "dashboard" | "control-hub" | "multiview" | "templates" | "schedule"): void;
}

// 報名數（2026-06-23 拉取，SportSplits raceId=19554 / TCU Miaoli Criterium）。
// event_id 非連號：4/5/6/7/8/9/10。
const ENTRIES: { group: string; eventId: number; count: number }[] = [
  { group: "男子E組", eventId: 10, count: 50 },
  { group: "男子D組", eventId: 9, count: 131 },
  { group: "男子C組", eventId: 7, count: 119 },
  { group: "女子D,Y12組", eventId: 8, count: 20 },
  { group: "女子A組", eventId: 5, count: 23 },
  { group: "男子B組", eventId: 6, count: 98 },
  { group: "男子A組", eventId: 4, count: 66 },
];
const TOTAL_ENTRIES = ENTRIES.reduce((s, e) => s + e.count, 0); // 507

// 賽程：依序出發，各組結束隨即頒獎。鐵則 — 出發只延後不提前。
const RACES: { start: string; group: string; duration: string; note?: string }[] = [
  { start: "08:00", group: "男子E（體驗）", duration: "25 分" },
  { start: "08:30", group: "男子D", duration: "22 圈 / 35 分", note: "DSQ > 38 km/h" },
  { start: "09:20", group: "男子C", duration: "30 圈 / 45 分", note: "DSQ > 40 km/h" },
  { start: "10:10", group: "女子 + Y12 挑戰", duration: "9 圈 / 30 分", note: "最短，頒獎反應要快" },
  { start: "10:40", group: "女子A", duration: "23 圈 / 40 分" },
  { start: "11:20", group: "男子B（大師）", duration: "35 圈 / 50 分", note: "DSQ > 42 km/h" },
  { start: "12:10", group: "男子A（精英）", duration: "40 圈 / 55 分" },
];

// 每組導播循環（×7）——事件驅動，非時鐘排程。
const DIRECTOR_LOOP = [
  "空檔（廠商片 / 背板）",
  "選手名單",
  "比賽中 / PGM 多機位",
  "終點衝刺",
  "成績榜",
  "頒獎",
  "→ 回空檔",
];

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl bg-card border border-border p-4 flex flex-col gap-3">
      <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">{title}</h2>
      {children}
    </section>
  );
}

export function Schedule({ onNavigate }: ScheduleProps) {
  return (
    <div className="min-h-screen bg-bg text-[#efeff1] flex flex-col">
      <PageHeader activePage="schedule" onNavigate={onNavigate} />

      <main className="flex-1 p-4 flex flex-col gap-4">
        <div className="flex items-baseline gap-3 flex-wrap">
          <h1 className="text-lg font-bold">苗栗客家圓樓繞圈賽 · 流程表</h1>
          <span className="text-xs text-muted">
            2026-06-28（日）· raceId 19554 · 全程約 5 小時（08:00–13:05）
          </span>
        </div>

        <div className="grid grid-cols-12 gap-4">
          {/* 賽程 */}
          <div className="col-span-12 lg:col-span-7">
            <Card title="賽程（依序出發 · 出發只延後不提前）">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left text-muted text-xs uppercase tracking-wider">
                    <th className="py-2 pr-3 font-medium">出發</th>
                    <th className="py-2 pr-3 font-medium">組別</th>
                    <th className="py-2 pr-3 font-medium">圈 / 時長</th>
                    <th className="py-2 font-medium">備註</th>
                  </tr>
                </thead>
                <tbody>
                  {RACES.map((r) => (
                    <tr key={r.start} className="border-t border-border">
                      <td className="py-2 pr-3 font-mono text-accent">{r.start}</td>
                      <td className="py-2 pr-3 font-medium">{r.group}</td>
                      <td className="py-2 pr-3 text-muted">{r.duration}</td>
                      <td className="py-2 text-xs text-muted">{r.note ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>

          {/* 報名數 */}
          <div className="col-span-12 lg:col-span-5">
            <Card title={`報名數 · 共 ${TOTAL_ENTRIES} 人`}>
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left text-muted text-xs uppercase tracking-wider">
                    <th className="py-2 pr-3 font-medium">組別</th>
                    <th className="py-2 pr-3 font-medium">event_id</th>
                    <th className="py-2 font-medium text-right">報名</th>
                  </tr>
                </thead>
                <tbody>
                  {ENTRIES.map((e) => (
                    <tr key={e.eventId} className="border-t border-border">
                      <td className="py-2 pr-3 font-medium">{e.group}</td>
                      <td className="py-2 pr-3 font-mono text-muted">{e.eventId}</td>
                      <td className="py-2 text-right font-mono">{e.count}</td>
                    </tr>
                  ))}
                  <tr className="border-t border-border font-semibold">
                    <td className="py-2 pr-3" colSpan={2}>
                      合計
                    </td>
                    <td className="py-2 text-right font-mono text-accent">{TOTAL_ENTRIES}</td>
                  </tr>
                </tbody>
              </table>
            </Card>
          </div>

          {/* 導播循環 */}
          <div className="col-span-12 lg:col-span-7">
            <Card title="每組導播循環（×7 · 事件驅動）">
              <ol className="flex flex-wrap items-center gap-2 text-sm">
                {DIRECTOR_LOOP.map((step, i) => (
                  <li key={step} className="flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-md bg-bg border border-border">{step}</span>
                    {i < DIRECTOR_LOOP.length - 2 && <span className="text-muted">→</span>}
                  </li>
                ))}
              </ol>
              <p className="text-xs text-muted leading-relaxed">
                自動：分組綁定、overlay 跟綁定組、比賽中 ↔ 空檔（AI 導播）、完賽 → 成績榜。
                手動 cue：選手名單時機、終點線 / 頒獎台實體 cam 對位。
              </p>
            </Card>
          </div>

          {/* 鐵則 */}
          <div className="col-span-12 lg:col-span-5">
            <Card title="鐵則">
              <ul className="text-sm flex flex-col gap-2 text-muted leading-relaxed">
                <li>
                  <span className="text-[#efeff1] font-medium">出發只延後不提前</span> — 不可用時鐘排程，
                  必須事件驅動（autoSwitch 挑最活躍組 + SportSplits 輪詢，延後自動吸收）。
                </li>
                <li>
                  <span className="text-[#efeff1] font-medium">女子 + Y12 僅 9 圈</span>，最快結束，頒獎反應要快。
                </li>
                <li>全程約 5 小時，確認 backend / OBS 不中斷。</li>
              </ul>
            </Card>
          </div>
        </div>
      </main>
    </div>
  );
}
