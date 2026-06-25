import { PageHeader } from "../components/PageHeader";
import { BitrateTuner } from "../components/BitrateTuner";

interface NetworkPageProps {
  onNavigate(
    page: "dashboard" | "control-hub" | "multiview" | "network" | "templates" | "schedule"
  ): void;
}

// Facebook Live 1080p30 推薦設定（對齊本機 OBS profile：VT 硬編 + ABR + 限制位元率）。
const FB_SETTINGS: { k: string; v: string }[] = [
  { k: "影像編碼器", v: "Apple VT H264 硬體" },
  { k: "位元率控制", v: "ABR + 限制位元率（VT 無 CBR）" },
  { k: "位元率", v: "4500 kbps（測速後依建議調）" },
  { k: "最大位元率", v: "6000 kbps（FB 上限）" },
  { k: "關鍵幀間隔", v: "2 秒" },
  { k: "Profile / B 訊框", v: "high / 關閉" },
  { k: "音訊", v: "160 kbps AAC" },
];

export function Network({ onNavigate }: NetworkPageProps) {
  return (
    <div className="min-h-screen bg-bg text-[#efeff1] flex flex-col">
      <PageHeader activePage="network" onNavigate={onNavigate} />

      <main className="flex-1 p-4 flex flex-col gap-4">
        <div className="flex items-baseline gap-3 flex-wrap">
          <h1 className="text-lg font-bold">流量調校 · 碼率優化</h1>
          <span className="text-xs text-muted">
            測上傳頻寬 → 算安全碼率；串流中追掉幀 → 即時升/降建議。僅建議，需手動套進 OBS。
          </span>
        </div>

        <div className="grid grid-cols-12 gap-4">
          {/* 主面板：測速 + 即時 verdict */}
          <div className="col-span-12 lg:col-span-5 xl:col-span-4">
            <BitrateTuner />
          </div>

          {/* FB Live 建議設定速查 */}
          <div className="col-span-12 lg:col-span-7 xl:col-span-5">
            <section className="rounded-xl bg-card border border-border p-4 flex flex-col gap-3 h-full">
              <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">
                Facebook Live · 1080p30 建議設定
              </h2>
              <table className="w-full text-sm border-collapse">
                <tbody>
                  {FB_SETTINGS.map((r) => (
                    <tr key={r.k} className="border-t border-border first:border-t-0">
                      <td className="py-2 pr-3 text-muted whitespace-nowrap">{r.k}</td>
                      <td className="py-2 font-medium">{r.v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="text-xs text-muted leading-relaxed flex flex-col gap-1.5 pt-1">
                <li>
                  <span className="text-[#efeff1] font-medium">需要 2× 上傳餘裕</span> —
                  碼率 4500 需上傳 ≥ 9 Mbps 才穩。
                </li>
                <li>
                  <span className="text-amber-400 font-medium">串流中不可測速</span> —
                  測速占滿上傳，反而造成掉幀（介面會擋）。
                </li>
                <li>
                  掉幀飆高且降碼率無效 → 降到 <span className="text-[#efeff1] font-medium">720p</span>，
                  穩定優先於畫質。
                </li>
              </ul>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
