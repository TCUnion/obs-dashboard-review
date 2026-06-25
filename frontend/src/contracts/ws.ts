// Runtime validation for inbound WebSocket server events.
//
// The backend casts payloads from its own typed state store, but the frontend used
// to blindly `as`-cast every frame — a renamed field or a corrupted frame would
// silently poison the Zustand store. We validate each frame against a discriminated
// union here and drop anything that doesn't match.
//
// Design: assert only the *load-bearing* field(s) of each payload and `.passthrough()`
// the rest. This catches gross corruption (wrong container type, missing key field,
// unknown event type) without rejecting otherwise-valid frames that gained or lost a
// non-critical field — important on a live system where a too-strict schema dropping
// real events would be worse than the bug it fixes.
//
// Keep the event list in sync with backend ws-hub.ts broadcasts and the handleMessage
// switch in hooks/useObsWebSocket.ts.

import { z } from "zod";

/** An object payload whose extra keys are preserved for the store. */
const passObj = z.object({}).passthrough();
const sceneObj = z.object({ sceneName: z.string() }).passthrough();
const sceneSuggestion = z.object({ sceneName: z.string() }).passthrough();

function ev<T extends string, D extends z.ZodTypeAny>(type: T, data: D) {
  return z.object({ type: z.literal(type), data });
}

export const ServerEventSchema = z.discriminatedUnion("type", [
  // connection
  ev("connection.changed", z.object({ connected: z.boolean() }).passthrough()),
  // scenes
  ev("scenes.list.changed", z.array(sceneObj)),
  ev("scenes.current.changed", sceneObj),
  ev("scenes.preview.changed", sceneObj.nullable()),
  ev("scenes.studio.changed", z.object({ enabled: z.boolean() }).passthrough()),
  ev("scenes.transition.changed", z.object({ list: z.array(z.string()) }).passthrough()),
  // audio
  ev("audio.input.changed", z.object({ inputName: z.string() }).passthrough()),
  ev("audio.input.removed", z.object({ inputName: z.string() }).passthrough()),
  // stream
  ev("stream.status.updated", z.object({ outputActive: z.boolean() }).passthrough()),
  ev("stream.outputs.changed", z.object({ streaming: z.boolean() }).passthrough()),
  // ai subtitle / chat
  ev("ai.subtitle.updated", z.object({ text: z.string() }).passthrough()),
  ev("ai.chat.updated", passObj),
  // alerts
  ev("alert.activated", z.object({ active: z.boolean() }).passthrough()),
  ev("alert.recovered", z.object({ active: z.boolean() }).passthrough()),
  // vdo presence
  ev("vdo.source.updated", z.object({ mobileId: z.string() }).passthrough()),
  ev("vdo.source.removed", z.object({ mobileId: z.string() }).passthrough()),
  // race
  ev("race.races.changed", z.array(passObj)),
  ev("race.events.changed", z.array(passObj)),
  ev("race.binding.changed", passObj),
  ev("race.leaderboard.updated", z.object({ rows: z.array(passObj) }).passthrough()),
  ev("race.simulation.changed", passObj),
  ev("race.crossing", z.object({ id: z.string() }).passthrough()),
  // scene director
  ev("ai.scene.suggested", sceneSuggestion),
  ev("ai.scene.switched", sceneSuggestion),
  ev("ai.scene.approved", sceneSuggestion),
  ev("ai.scene.rejected", sceneSuggestion),
  ev("ai.scene.toggled", z.object({ enabled: z.boolean() }).passthrough()),
  ev("ai.scene.autopilot", z.object({ autopilot: z.boolean() }).passthrough()),
  ev("ai.scene.override", z.object({ until: z.number().nullable() }).passthrough()),
  ev("ai.scene.error", z.object({ message: z.string() }).passthrough()),
  ev("ai.scene.ollama", passObj),
  // media playlist
  ev("media.playlist.updated", passObj),
  // bitrate tuner
  ev("network.tune.updated", z.object({ verdict: z.string() }).passthrough()),
  // server control frames (not dispatched, but valid — don't warn on them)
  ev("server.hello", z.unknown()),
  ev("server.subscribed", z.unknown()),
  ev("server.pong", z.unknown()),
  ev("server.error", z.unknown()),
]);

export type ServerEvent = z.infer<typeof ServerEventSchema>;

/**
 * Validate a raw inbound frame. Returns the typed event, or null (with a console
 * warning) when the frame is malformed or of an unknown type — the caller drops it.
 */
export function parseServerEvent(raw: unknown): { type: string; data: unknown } | null {
  const result = ServerEventSchema.safeParse(raw);
  if (!result.success) {
    const type = (raw as { type?: unknown })?.type;
    console.warn("[ws] dropped invalid server event", { type, issues: result.error.issues });
    return null;
  }
  return result.data as { type: string; data: unknown };
}
