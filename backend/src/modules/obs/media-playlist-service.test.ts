import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Env } from "../../config/env.js";
import { MediaPlaylistSchema } from "../../contracts/media-playlist.js";
import { MediaPlaylistService } from "./media-playlist-service.js";

/** Minimal fake of the obs-websocket client the service touches. */
class FakeWs {
  handlers: Record<string, Array<(d: unknown) => void>> = {};
  calls: Array<{ req: string; data: Record<string, unknown> }> = [];
  on(ev: string, fn: (d: unknown) => void) {
    (this.handlers[ev] ??= []).push(fn);
  }
  off(ev: string, fn: (d: unknown) => void) {
    this.handlers[ev] = (this.handlers[ev] ?? []).filter((f) => f !== fn);
  }
  emit(ev: string, data: unknown) {
    for (const fn of this.handlers[ev] ?? []) fn(data);
  }
  async call(req: string, data: Record<string, unknown>) {
    this.calls.push({ req, data });
  }
}

/** Minimal fake of the state store the service mirrors into / reads the race off. */
class FakeStore {
  listeners: Array<(e: { type: string; data: unknown }) => void> = [];
  lastMedia: Record<string, unknown> | null = null;
  leaderboard: unknown = null;
  onEvent(fn: (e: { type: string; data: unknown }) => void) {
    this.listeners.push(fn);
  }
  offEvent(fn: (e: { type: string; data: unknown }) => void) {
    this.listeners = this.listeners.filter((f) => f !== fn);
  }
  setMediaPlaylist(s: Record<string, unknown>) {
    this.lastMedia = s;
  }
  getRace() {
    return { leaderboard: this.leaderboard };
  }
  /** Simulate a race.leaderboard.updated broadcast with a given latest-split time. */
  emitRace(latestSplitAt: number | null) {
    const board = { activity: { latestSplitAt } };
    this.leaderboard = board;
    for (const fn of this.listeners) fn({ type: "race.leaderboard.updated", data: board });
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const scenesSwitched = (ws: FakeWs) =>
  ws.calls.filter((c) => c.req === "SetCurrentProgramScene").map((c) => c.data.sceneName);

describe("MediaPlaylistSchema", () => {
  it("accepts a valid playlist", () => {
    const r = MediaPlaylistSchema.safeParse({
      segments: [{ scene: "A", source: "a", interstitial: { type: "image", scene: "BG", holdMs: 1000 } }],
    });
    expect(r.success).toBe(true);
  });
  it("rejects an empty segment list", () => {
    expect(MediaPlaylistSchema.safeParse({ segments: [] }).success).toBe(false);
  });
  it("rejects an image interstitial without holdMs", () => {
    const r = MediaPlaylistSchema.safeParse({
      segments: [{ scene: "A", source: "a", interstitial: { type: "image", scene: "BG" } }],
    });
    expect(r.success).toBe(false);
  });
});

describe("MediaPlaylistService sequencing", () => {
  let dir: string;
  let ws: FakeWs;
  let store: FakeStore;
  let svc: MediaPlaylistService;

  type ClientArg = ConstructorParameters<typeof MediaPlaylistService>[1];
  type StoreArg = ConstructorParameters<typeof MediaPlaylistService>[2];

  function makeService(playlist: unknown, envExtra: Record<string, unknown> = {}): MediaPlaylistService {
    const path = join(dir, "playlist.json");
    writeFileSync(path, JSON.stringify(playlist));
    const env = { MEDIA_PLAYLIST_PATH: path, ...envExtra } as unknown as Env;
    const client = { ws, isConnected: () => true } as unknown as ClientArg;
    return new MediaPlaylistService(env, client, store as unknown as StoreArg);
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "playlist-"));
    ws = new FakeWs();
    store = new FakeStore();
  });
  afterEach(() => {
    svc?.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  it("runs content → video interstitial → next content → loops", async () => {
    svc = makeService({
      loop: true,
      segments: [
        { scene: "C0", source: "c0", interstitial: { type: "video", scene: "I0", source: "i0" } },
        { scene: "C1", source: "c1", interstitial: { type: "video", scene: "I1", source: "i1" } },
      ],
    });
    expect(svc.start()).toBe(true);
    await flush();
    expect(scenesSwitched(ws)).toEqual(["C0"]); // begins on first content

    ws.emit("MediaInputPlaybackEnded", { inputName: "c0" });
    await flush();
    expect(scenesSwitched(ws)).toEqual(["C0", "I0"]); // content done → interstitial

    ws.emit("MediaInputPlaybackEnded", { inputName: "i0" });
    await flush();
    expect(scenesSwitched(ws)).toEqual(["C0", "I0", "C1"]); // interstitial done → next clip

    ws.emit("MediaInputPlaybackEnded", { inputName: "c1" });
    await flush();
    ws.emit("MediaInputPlaybackEnded", { inputName: "i1" });
    await flush();
    expect(scenesSwitched(ws)).toEqual(["C0", "I0", "C1", "I1", "C0"]); // loops back
  });

  it("advances past an image interstitial after holdMs", async () => {
    svc = makeService({
      loop: false,
      segments: [
        { scene: "C0", source: "c0", interstitial: { type: "image", scene: "BG", holdMs: 10 } },
        { scene: "C1", source: "c1" },
      ],
    });
    svc.start();
    await flush();
    ws.emit("MediaInputPlaybackEnded", { inputName: "c0" });
    await flush();
    expect(scenesSwitched(ws)).toEqual(["C0", "BG"]); // holding the backdrop
    await new Promise((r) => setTimeout(r, 30)); // wait out holdMs
    expect(scenesSwitched(ws)).toEqual(["C0", "BG", "C1"]); // advanced after hold
  });

  it("returns false when no playlist file exists", () => {
    const env = { MEDIA_PLAYLIST_PATH: join(dir, "missing.json") } as unknown as Env;
    const client = { ws, isConnected: () => true } as unknown as ClientArg;
    const s = new MediaPlaylistService(env, client, store as unknown as StoreArg);
    expect(s.start()).toBe(false);
    s.stop();
  });

  it("saveConfig writes the playlist and (re)starts from segment 0", async () => {
    const env = { MEDIA_PLAYLIST_PATH: join(dir, "editor.json") } as unknown as Env;
    const client = { ws, isConnected: () => true } as unknown as ClientArg;
    svc = new MediaPlaylistService(env, client, store as unknown as StoreArg);
    expect(svc.start()).toBe(false); // no file yet → idle
    expect(svc.getConfig()).toBeNull();

    await svc.saveConfig({
      loop: true,
      segments: [{ scene: "X0", source: "x0" }, { scene: "X1", source: "x1" }],
    });
    await flush();
    expect(svc.getConfig()?.segments).toHaveLength(2);
    expect(scenesSwitched(ws)).toEqual(["X0"]); // reload begins at segment 0

    ws.emit("MediaInputPlaybackEnded", { inputName: "x0" });
    await flush();
    expect(scenesSwitched(ws)).toEqual(["X0", "X1"]); // advances on real end event
  });

  it("pause stops advancing; resume replays the current clip", async () => {
    svc = makeService({
      loop: true,
      segments: [
        { scene: "C0", source: "c0", interstitial: { type: "video", scene: "I0", source: "i0" } },
        { scene: "C1", source: "c1", interstitial: { type: "video", scene: "I1", source: "i1" } },
      ],
    });
    svc.start();
    await flush();
    expect(scenesSwitched(ws)).toEqual(["C0"]);

    await svc.pause();
    ws.emit("MediaInputPlaybackEnded", { inputName: "c0" });
    await flush();
    expect(scenesSwitched(ws)).toEqual(["C0"]); // paused → ignored, no interstitial

    await svc.resume();
    await flush();
    expect(scenesSwitched(ws)).toEqual(["C0", "C0"]); // resume re-asserts current clip
  });

  it("skip advances to the next segment immediately", async () => {
    svc = makeService({
      loop: true,
      segments: [
        { scene: "C0", source: "c0", interstitial: { type: "video", scene: "I0", source: "i0" } },
        { scene: "C1", source: "c1" },
      ],
    });
    svc.start();
    await flush();
    expect(scenesSwitched(ws)).toEqual(["C0"]);

    await svc.skip();
    await flush();
    expect(scenesSwitched(ws)).toEqual(["C0", "C1"]); // skipped interstitial → next content
  });

  it("race gate suppresses playback while live and resumes on a gap", async () => {
    svc = makeService(
      {
        loop: true,
        segments: [{ scene: "C0", source: "c0" }, { scene: "C1", source: "c1" }],
      },
      { MEDIA_PLAYLIST_RACE_GATE: true, MEDIA_PLAYLIST_RACE_IDLE_MS: 60_000 }
    );
    svc.start();
    await flush();
    expect(scenesSwitched(ws)).toEqual(["C0"]); // no race yet → ads play

    store.emitRace(Date.now()); // fresh crossing → race live → gate closes
    await flush();
    ws.emit("MediaInputPlaybackEnded", { inputName: "c0" });
    await flush();
    expect(scenesSwitched(ws)).toEqual(["C0"]); // gated → does not advance

    store.emitRace(Date.now() - 120_000); // no crossing for >idle → gap → gate opens
    await flush();
    expect(scenesSwitched(ws)).toEqual(["C0", "C0"]); // resumed → re-asserts current clip
  });
});
