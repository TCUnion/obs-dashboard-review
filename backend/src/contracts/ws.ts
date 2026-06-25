import { z } from "zod";

export const SubscriptionChannelSchema = z.enum([
  "connection",
  "scenes",
  "audio",
  "stream",
  "ai.subtitle",
  "ai.chat",
  "ai.scene",
  "alerts",
  "vdo.presence",
  "race",
  "media",
  "network",
]);

export const ClientMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("client.hello"),
    data: z.object({ version: z.string() }),
  }),
  z.object({
    type: z.literal("client.subscribe"),
    data: z.object({ channels: z.array(SubscriptionChannelSchema) }),
  }),
  z.object({
    type: z.literal("client.ping"),
    data: z.object({ timestamp: z.number() }),
  }),
]);

export type ClientMessage = z.infer<typeof ClientMessageSchema>;
