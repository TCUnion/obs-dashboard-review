import { timingSafeEqual } from "node:crypto";

/**
 * Constant-time string comparison. Avoids leaking how many leading characters of a
 * token matched via response timing. Length is compared first (not secret for the
 * fixed-length UUIDv4 tokens used here) because timingSafeEqual requires equal-length
 * buffers.
 */
export function safeEqualStr(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}
