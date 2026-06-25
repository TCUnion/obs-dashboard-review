import { logger } from "../../config/logger.js";
import type { Env } from "../../config/env.js";
import type { ObsRequestMapper } from "../obs/obs-request-mapper.js";
import type { RaceLeaderboardState, RaceLeaderRow } from "../../types/state.js";

/**
 * Pushes live leaderboard fragments into OBS GDI+ Text Sources.
 * Each source is optional — empty env var = skip that overlay slot.
 */
export class RaceOverlayWriter {
  constructor(private env: Env, private mapper: ObsRequestMapper) {}

  async write(board: RaceLeaderboardState): Promise<void> {
    const top = board.rows.slice(0, 3);
    const lapInfo = this.formatLapInfo(board);

    const tasks: Array<Promise<void>> = [];
    if (this.env.OBS_RACE_EVENT_SOURCE)
      tasks.push(this.setText(this.env.OBS_RACE_EVENT_SOURCE, board.eventName));
    if (this.env.OBS_RACE_TOP1_SOURCE)
      tasks.push(this.setText(this.env.OBS_RACE_TOP1_SOURCE, this.formatRow(top[0], 1)));
    if (this.env.OBS_RACE_TOP2_SOURCE)
      tasks.push(this.setText(this.env.OBS_RACE_TOP2_SOURCE, this.formatRow(top[1], 2)));
    if (this.env.OBS_RACE_TOP3_SOURCE)
      tasks.push(this.setText(this.env.OBS_RACE_TOP3_SOURCE, this.formatRow(top[2], 3)));
    if (this.env.OBS_RACE_LAP_INFO_SOURCE)
      tasks.push(this.setText(this.env.OBS_RACE_LAP_INFO_SOURCE, lapInfo));

    const results = await Promise.allSettled(tasks);
    for (const r of results) {
      if (r.status === "rejected") {
        logger.debug({ err: (r.reason as Error)?.message }, "Race overlay write failed");
      }
    }
  }

  private async setText(sourceName: string, text: string): Promise<void> {
    await this.mapper.setInputSettings(sourceName, { text });
  }

  private formatRow(row: RaceLeaderRow | undefined, rank: number): string {
    if (!row) return `${rank}. —`;
    const time = row.finishTime ?? (row.lap != null ? `Lap ${row.lap}` : "");
    const team = row.team ? ` (${row.team})` : "";
    return `${rank}. #${row.raceNo} ${row.name}${team}  ${time}`.trim();
  }

  private formatLapInfo(board: RaceLeaderboardState): string {
    const leader = board.rows[0];
    if (!leader) return "";
    const lap = leader.lap != null ? `第 ${leader.lap} 圈` : "";
    const time = leader.finishTime ?? "";
    return [board.eventName, lap, time].filter(Boolean).join(" · ");
  }
}
