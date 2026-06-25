import { z } from "zod";

export const VdoMobileStateSchema = z.object({
  mobileId: z.string().min(1),
  streamId: z.string().min(1),
  label: z.string().min(1),
  token: z.string().uuid(),
  status: z.enum(["offline", "scanning", "online"]),
  pushLandingUrl: z.string().url(),
  pushUrl: z.string().url(),
  viewUrl: z.string().url(),
  createdAt: z.number().int().nonnegative(),
  connectedAt: z.number().int().nonnegative().nullable(),
  lastSeenAt: z.number().int().nonnegative().nullable(),
});

export const VdoHelloSchema = z.object({
  type: z.literal("vdo.hello"),
  mobileId: z.string().min(1),
  token: z.string().uuid(),
});

export const VdoHeartbeatSchema = z.object({
  type: z.literal("vdo.heartbeat"),
  mobileId: z.string().min(1),
  timestamp: z.number().int().nonnegative(),
});

export const VdoMobileMessageSchema = z.discriminatedUnion("type", [
  VdoHelloSchema,
  VdoHeartbeatSchema,
]);

export const CreateVdoSourceRequestSchema = z.object({
  label: z.string().trim().min(1).max(100),
});

export type VdoMobileState = z.infer<typeof VdoMobileStateSchema>;
export type VdoHello = z.infer<typeof VdoHelloSchema>;
export type VdoHeartbeat = z.infer<typeof VdoHeartbeatSchema>;
export type VdoMobileMessage = z.infer<typeof VdoMobileMessageSchema>;
export type CreateVdoSourceRequest = z.infer<typeof CreateVdoSourceRequestSchema>;
