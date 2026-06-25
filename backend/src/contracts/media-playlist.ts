import { z } from "zod";

/**
 * Schema for the multi-clip media playlist (MEDIA_PLAYLIST_PATH).
 *
 * Playback runs: segment[0] content → its interstitial → segment[1] content → … →
 * loop back to segment[0]. Each segment's interstitial is optional and can be a video
 * (advance when it finishes) or a static image/backdrop scene (advance after holdMs).
 */
const InterstitialVideoSchema = z.object({
  type: z.literal("video"),
  /** Scene to show while the interstitial plays. */
  scene: z.string().min(1),
  /** Media/VLC source inside that scene; restarted from 0, advance on its end. */
  source: z.string().min(1),
});

const InterstitialImageSchema = z.object({
  type: z.literal("image"),
  /** Scene to hold (a backdrop / 開場 still). */
  scene: z.string().min(1),
  /** How long to hold before advancing to the next content clip (ms). */
  holdMs: z.number().int().positive(),
});

export const InterstitialSchema = z.discriminatedUnion("type", [
  InterstitialVideoSchema,
  InterstitialImageSchema,
]);

export const MediaSegmentSchema = z.object({
  /** Optional label for logs. */
  name: z.string().optional(),
  /** Scene that contains the content clip. */
  scene: z.string().min(1),
  /** Media/VLC source for the content clip (loop OFF so it emits playback-ended). */
  source: z.string().min(1),
  /** What to play after this clip before the next. Omit for none. */
  interstitial: InterstitialSchema.optional(),
});

export const MediaPlaylistSchema = z.object({
  /** Loop back to the first segment after the last. Default true. */
  loop: z.boolean().default(true),
  segments: z.array(MediaSegmentSchema).min(1),
});

export type Interstitial = z.infer<typeof InterstitialSchema>;
export type MediaSegment = z.infer<typeof MediaSegmentSchema>;
export type MediaPlaylist = z.infer<typeof MediaPlaylistSchema>;
