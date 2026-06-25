import { useRef, useState } from "react";

interface HistoryRow {
  raceId: number;
  title: string | null;
  eventAt: string | null;
  location: string | null;
  category: string | null;
  rank: number | null;
  categoryRank: number | null;
  finishTime: string | null;
  gapText: string | null;
  speedKmh: number | null;
  status: string | null;
}

export function AthleteHistory() {
  const [name, setName] = useState("");
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Monotonic request id: a slow earlier search must not overwrite a newer one's result.
  const seq = useRef(0);

  async function search() {
    const q = name.trim();
    if (!q) return;
    const mySeq = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/athletes/history?name=${encodeURIComponent(q)}&limit=30`);
      if (mySeq !== seq.current) return; // superseded by a newer search
      if (res.status === 503) {
        setError("選手資料庫未設定 (AI_OBS_DATABASE_URL)");
        setRows(null);
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { history: HistoryRow[] };
      if (mySeq !== seq.current) return; // superseded while parsing
      setRows(data.history);
    } catch (e) {
      if (mySeq !== seq.current) return;
      setError(e instanceof Error ? e.message : String(e));
      setRows(null);
    } finally {
      if (mySeq === seq.current) setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 p-4 rounded-xl bg-card border border-border h-full min-h-0">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">
          選手歷史成績
        </h2>
      </div>

      <div className="flex gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && search()}
          placeholder="輸入選手姓名…"
          className="flex-1 text-sm px-2.5 py-1.5 rounded bg-surface border border-border text-[#efeff1] placeholder:text-muted focus:border-accent outline-none"
        />
        <button
          onClick={search}
          disabled={loading || !name.trim()}
          className="text-xs px-3 py-1.5 rounded bg-accent/20 text-accent hover:bg-accent/30 border border-accent/50 disabled:opacity-50 font-medium"
        >
          {loading ? "查詢中…" : "查詢"}
        </button>
      </div>

      {error && (
        <p className="text-xs text-red-400 px-2 py-1 bg-red-900/20 rounded border border-red-900/50">
          ⚠ {error}
        </p>
      )}

      {rows && rows.length === 0 && !error && (
        <p className="text-sm text-muted italic">查無此選手歷史成績</p>
      )}

      {rows && rows.length > 0 && (
        <div className="overflow-y-auto flex-1 min-h-0 -mx-1">
          <table className="w-full text-[11px] border-collapse">
            <thead className="sticky top-0 bg-card">
              <tr className="text-muted text-left">
                <th className="px-1.5 py-1 font-medium">日期</th>
                <th className="px-1.5 py-1 font-medium">賽事</th>
                <th className="px-1.5 py-1 font-medium">組別</th>
                <th className="px-1.5 py-1 font-medium text-right">總</th>
                <th className="px-1.5 py-1 font-medium text-right">組</th>
                <th className="px-1.5 py-1 font-medium text-right">成績</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.raceId} className="border-t border-border/50 hover:bg-surface/40">
                  <td className="px-1.5 py-1 font-mono text-muted whitespace-nowrap">
                    {r.eventAt ? r.eventAt.slice(0, 10) : "—"}
                  </td>
                  <td className="px-1.5 py-1 text-[#efeff1] max-w-[180px] truncate" title={r.title ?? ""}>
                    {r.title ?? "—"}
                  </td>
                  <td className="px-1.5 py-1 text-muted whitespace-nowrap">{r.category ?? "—"}</td>
                  <td className="px-1.5 py-1 text-right font-mono text-accent">{r.rank ?? "—"}</td>
                  <td className="px-1.5 py-1 text-right font-mono text-muted">{r.categoryRank ?? "—"}</td>
                  <td className="px-1.5 py-1 text-right font-mono text-muted whitespace-nowrap">
                    {r.status === "FIN" || !r.status ? r.finishTime ?? "—" : r.status}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
