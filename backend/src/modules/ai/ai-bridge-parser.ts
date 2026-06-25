/**
 * Parses raw OBS Text Source settings into domain values.
 *
 * OBS Text (GDI+) sources store their text in `inputSettings.text`.
 * Freetype2 sources also use `text`. We read this field.
 */
export function parseTextSourceContent(settings: Record<string, unknown>): string {
  const text = settings["text"];
  if (typeof text === "string") return text;
  return "";
}

/**
 * Determines whether the subtitle text is "fresh" — i.e. was updated
 * within the staleness window (default 30 s).
 */
export function isSubtitleFresh(lastChangedAt: number, stalenessMs = 30_000): boolean {
  return Date.now() - lastChangedAt < stalenessMs;
}

/**
 * Chat answer format expected from ai_chat_assistant.py:
 *   Multi-line text where we take the full string as answer.
 *
 * Status source values expected: "idle" | "thinking" | "ready" | "error"
 */
export function parseChatStatus(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (["idle", "thinking", "ready", "error"].includes(trimmed)) return trimmed;
  return "idle";
}
