import { readFileSync } from "node:fs";
import pg from "pg";
import { logger } from "../../config/logger.js";

/**
 * Pinned Supabase Root 2021 CA (self-signed root of the *.pooler.supabase.com chain).
 * Lives at backend/certs/ in both tsx-from-src and compiled-dist layouts (../../../
 * resolves to the backend root either way). Pinning the root + rejectUnauthorized
 * gives full cert verification — no MITM — without trusting the whole system store.
 */
const SUPABASE_CA = (() => {
  try {
    return readFileSync(new URL("../../../certs/supabase-root-2021-ca.crt", import.meta.url), "utf8");
  } catch {
    return null;
  }
})();

/**
 * Read-only access to the ai_obs Supabase DB for athlete history + race context.
 * See docs/ai-obs/README.md. The account is SELECT-only (writes are rejected by
 * the DB), but we still use parametrized queries everywhere as defence in depth.
 *
 * Disabled gracefully when AI_OBS_DATABASE_URL is empty — every method throws
 * AthleteDbDisabledError so callers can return a clean 503.
 */
export class AthleteDbDisabledError extends Error {
  constructor() {
    super("Athlete DB not configured (set AI_OBS_DATABASE_URL)");
    this.name = "AthleteDbDisabledError";
  }
}

export interface AthleteHistoryRow {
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
  laps: number | null;
  points: number | null;
  status: string | null;
  /** true when this row is a career highlight (best placing), not recent form. */
  highlight?: boolean;
}

const QUERY_TIMEOUT_MS = 6000;

export class AthleteDb {
  private pool: pg.Pool | null = null;
  readonly enabled: boolean;

  constructor(private url: string) {
    this.enabled = url.trim().length > 0;
  }

  private getPool(): pg.Pool {
    if (!this.enabled) throw new AthleteDbDisabledError();
    if (!this.pool) {
      const isSupabase = /supabase\.com/.test(this.url);
      if (isSupabase && !SUPABASE_CA) {
        // Fail closed: never silently fall back to an unverified TLS connection.
        throw new Error(
          "Supabase CA cert missing at backend/certs/supabase-root-2021-ca.crt — refusing to connect without certificate verification"
        );
      }
      this.pool = new pg.Pool({
        connectionString: this.url,
        max: 3,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 8_000,
        query_timeout: QUERY_TIMEOUT_MS,
        statement_timeout: QUERY_TIMEOUT_MS,
        // Verify the Supabase pooler cert against the pinned root (rejectUnauthorized
        // defaults to true under ca). Non-Supabase URLs keep default behaviour.
        ssl: isSupabase ? { ca: SUPABASE_CA as string, rejectUnauthorized: true } : undefined,
      });
      this.pool.on("error", (err) =>
        logger.warn({ err: err.message }, "Athlete DB pool error")
      );
      logger.info("Athlete DB pool initialized");
    }
    return this.pool;
  }

  async healthCheck(): Promise<boolean> {
    if (!this.enabled) return false;
    try {
      await this.getPool().query("select 1");
      return true;
    } catch (err) {
      logger.debug({ err: (err as Error).message }, "Athlete DB health check failed");
      return false;
    }
  }

  /** Resolve a bib in a given race to its rider name + member id. */
  async resolveBib(
    raceId: number,
    bib: string
  ): Promise<{ memberId: number | null; riderName: string | null } | null> {
    const { rows } = await this.getPool().query(
      `select member_id, rider_name from race_results
       where race_id = $1 and bib = $2 limit 1`,
      [raceId, bib]
    );
    if (rows.length === 0) return null;
    return { memberId: rows[0].member_id ?? null, riderName: rows[0].rider_name ?? null };
  }

  /**
   * Cross-race history for one athlete, newest first. Match by member_id when
   * known (most reliable), else by exact rider_name. Optionally exclude the
   * current race so commentary only shows *past* results.
   */
  async history(opts: {
    memberId?: number | null;
    name?: string | null;
    excludeRaceId?: number | null;
    limit?: number;
    /** "recent" = newest first (default). "best" = lowest category rank first. */
    order?: "recent" | "best";
  }): Promise<AthleteHistoryRow[]> {
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
    const best = opts.order === "best";
    const where: string[] = [];
    const params: unknown[] = [];
    if (opts.memberId != null) {
      params.push(opts.memberId);
      where.push(`rr.member_id = $${params.length}`);
    } else if (opts.name) {
      params.push(opts.name);
      where.push(`rr.rider_name = $${params.length}`);
    } else {
      return [];
    }
    if (opts.excludeRaceId != null) {
      params.push(opts.excludeRaceId);
      where.push(`rr.race_id <> $${params.length}`);
    }
    if (best) where.push(`rr.category_rank is not null`);
    params.push(limit);
    const orderBy = best
      ? "rr.category_rank asc, sr.event_at desc nulls last"
      : "sr.event_at desc nulls last";
    const { rows } = await this.getPool().query(
      `select sr.id as race_id, sr.title, sr.event_at, sr.location,
              rr.category, rr.rank, rr.category_rank, rr.finish_time,
              rr.gap_text, rr.speed_kmh, rr.laps, rr.points, rr.status
       from race_results rr
       join site_races sr on sr.id = rr.race_id
       where ${where.join(" and ")}
       order by ${orderBy}
       limit $${params.length}`,
      params
    );
    return rows.map((r) => ({
      raceId: r.race_id,
      title: r.title,
      eventAt: r.event_at,
      location: r.location,
      category: r.category,
      rank: r.rank,
      categoryRank: r.category_rank,
      finishTime: r.finish_time,
      gapText: r.gap_text,
      speedKmh: r.speed_kmh != null ? Number(r.speed_kmh) : null,
      laps: r.laps,
      points: r.points,
      status: r.status,
    }));
  }

  /**
   * Recent form + career highlights, deduped. Returns the most recent N races,
   * then the best-placed M races that aren't already in the recent set (flagged
   * highlight: true). Good for a commentary card: "current form + best ever".
   */
  async mixed(opts: {
    memberId?: number | null;
    name?: string | null;
    excludeRaceId?: number | null;
    recent?: number;
    best?: number;
  }): Promise<AthleteHistoryRow[]> {
    const recentN = Math.min(Math.max(opts.recent ?? 3, 0), 10);
    const bestN = Math.min(Math.max(opts.best ?? 2, 0), 10);
    const base = {
      memberId: opts.memberId,
      name: opts.name,
      excludeRaceId: opts.excludeRaceId,
    };
    const recent = recentN > 0 ? await this.history({ ...base, limit: recentN }) : [];
    const seen = new Set(recent.map((r) => `${r.raceId}:${r.category ?? ""}`));
    let highlights: AthleteHistoryRow[] = [];
    if (bestN > 0) {
      const best = await this.history({ ...base, order: "best", limit: recentN + bestN });
      highlights = best
        .filter((r) => !seen.has(`${r.raceId}:${r.category ?? ""}`))
        .slice(0, bestN)
        .map((r) => ({ ...r, highlight: true }));
    }
    return [...recent, ...highlights];
  }

  /** Convenience: resolve a bib in a race then return that athlete's past results. */
  async historyByBib(raceId: number, bib: string, limit?: number): Promise<{
    rider: { memberId: number | null; riderName: string | null } | null;
    history: AthleteHistoryRow[];
  }> {
    const rider = await this.resolveBib(raceId, bib);
    if (!rider) return { rider: null, history: [] };
    const history = await this.history({
      memberId: rider.memberId,
      name: rider.memberId == null ? rider.riderName : null,
      excludeRaceId: raceId,
      limit,
    });
    return { rider, history };
  }

  async close(): Promise<void> {
    if (this.pool) {
      await this.pool.end().catch(() => {});
      this.pool = null;
    }
  }
}
