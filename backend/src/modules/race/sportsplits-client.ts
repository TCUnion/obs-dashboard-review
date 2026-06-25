/**
 * Minimal SportSplits v2 client — subset of TCU賽事成績/src/lib/sportsplits.ts.
 * Only the endpoints needed for live overlay are included.
 */

export class SportSplitsError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface SsRace {
  Id: number;
  date?: string;
  end_date?: string | null;
  name?: string;
  banner?: string;
  slug?: string;
  location?: string;
}

export interface SsRaceListItem {
  Id: number;
  name: string;
  banner?: string;
  date: string;
  slug?: string;
}

export interface SsEvent {
  event_id: number;
  EventId?: number;
  EventDescr?: string;
  date?: string;
  name?: string;
  display_name?: string;
}

export interface SsPaginated<T> {
  current_page?: number;
  data: T[];
  last_page?: number;
  total?: number;
}

export interface SsResultSplit {
  split_id?: number;
  order?: number;
  name?: string;
  type_id?: number;
  overall_pos?: number | null;
  split_overall_pos?: number | null;
  split_time?: string;
  race_time?: string; // elapsed from race start to this split (HH:MM:SS)
  leg_time?: string;
  tod?: string;
  split_pace?: string;
  split_speed?: number;
  /** Predicted race_time at next split (HH:MM:SS). */
  estimated_next_split_race_time?: string;
  estimated_next_split_tod?: string;
  split?: { lap_no?: number; distance_from_start?: number };
}

export interface SsStartListAthlete {
  athlete_id?: number;
  race_no: number | string;
  bib?: number | string;
  alpha_race_no?: string;
  first_name?: string;
  last_name?: string;
  name?: string;
  gender?: { id?: number; code?: string; name?: string };
  category?: { id?: number; code?: string; name?: string };
  club?: { id?: number; name?: string; code?: string };
  team1?: { id?: number; name?: string };
  import_key?: string;
  wave?: { id?: number; name?: string };
  event_id?: number;
}

export interface SsRaceEventSplit {
  split_id?: number;
  name?: string;
  order?: number;
  lap_no?: number;
  distance_from_start?: number;
  type_id?: number;
}

export interface SsIndividualResult {
  athlete_id?: number;
  race_no: string | number;
  bib?: number | string;
  first_name?: string;
  last_name?: string;
  unicode_name?: string;
  name?: string;
  gender?: { id?: number; code?: string; name?: string };
  category?: { id?: number; code?: string; name?: string };
  club?: { id?: number; name?: string };
  team?: { id?: number; name?: string };
  finish_status?: { id?: number; code?: string; name?: string; web_name?: string };
  overall_pos?: number;
  rank_overall?: number;
  finish_time?: string;
  net_time?: string;
  no_laps?: number;
  last_lap?: string;
  splits?: SsResultSplit[];
}

export interface SsClientOptions {
  apiKey: string;
  baseUrl: string;
}

export class SportSplitsClient {
  constructor(private opts: SsClientOptions) {}

  private async fetch<T>(path: string): Promise<T> {
    if (!this.opts.apiKey) throw new SportSplitsError(500, "SPORTSPLITS_API_KEY not set");
    const url = `${this.opts.baseUrl}${path.startsWith("/") ? "" : "/"}${path}`;
    const res = await fetch(url, {
      headers: { "X-API-Key": this.opts.apiKey, Accept: "application/json" },
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new SportSplitsError(res.status, `SportSplits ${res.status}: ${txt.slice(0, 200)}`);
    }
    return (await res.json()) as T;
  }

  listRaces(): Promise<SsPaginated<SsRaceListItem>> {
    return this.fetch(`/races?per_page=200`);
  }

  getRace(raceId: string | number): Promise<SsRace> {
    return this.fetch(`/races/${raceId}`);
  }

  listEvents(raceId: string | number): Promise<SsPaginated<SsEvent>> {
    return this.fetch(`/races/${raceId}/events`);
  }

  /** Individual results (live: published rows + ranking). */
  results(
    raceId: string | number,
    eventId: number,
    opts: { perPage?: number; splits?: boolean } = {}
  ): Promise<SsPaginated<SsIndividualResult>> {
    const perPage = opts.perPage ?? 500;
    const qs = new URLSearchParams({ per_page: String(perPage) });
    // spec defines ?splits as boolean → use "true". Laravel-backed APIs also
    // accept "1" but the docs explicitly type this as a boolean.
    if (opts.splits) qs.set("splits", "true");
    return this.fetch(
      `/races/${raceId}/events/${eventId}/results/individuals?${qs}`
    );
  }

  /** Split definitions for an event (timing-point list). lap_no per split. */
  listSplits(
    raceId: string | number,
    eventId: number
  ): Promise<SsPaginated<SsRaceEventSplit>> {
    return this.fetch(`/races/${raceId}/events/${eventId}/splits`);
  }

  /** Registered start list — superset of /results/individuals (includes DNS/DNF). */
  listStartList(
    raceId: string | number,
    eventId: number
  ): Promise<SsPaginated<SsStartListAthlete>> {
    return this.fetch(
      `/races/${raceId}/events/${eventId}/start-list?per_page=500`
    );
  }

  /** Single athlete with full splits[] inlined. */
  async athleteWithSplits(
    raceId: string | number,
    eventId: number,
    raceNo: string | number
  ): Promise<SsIndividualResult> {
    const r = await this.fetch<{ race_event_result: SsIndividualResult }>(
      `/races/${raceId}/events/${eventId}/results/individuals/${encodeURIComponent(String(raceNo))}?splits=true`
    );
    return r.race_event_result;
  }
}
