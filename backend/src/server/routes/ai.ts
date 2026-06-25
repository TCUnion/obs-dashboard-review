import { Router } from "express";
import { AiSubtitleResponseSchema, AiChatResponseSchema } from "../../contracts/api.js";
import type { DashboardQueryService } from "../../modules/dashboard/dashboard-query-service.js";

export function aiRouter(query: DashboardQueryService): Router {
  const router = Router();

  router.get("/ai/subtitle", (_req, res) => {
    const subtitle = query.getAiSubtitle();
    if (!subtitle) {
      res.status(503).json({ error: "Subtitle state not yet available" });
      return;
    }
    res.json(AiSubtitleResponseSchema.parse(subtitle));
  });

  router.get("/ai/chat", (_req, res) => {
    const chat = query.getAiChat();
    if (!chat) {
      res.status(503).json({ error: "Chat state not yet available" });
      return;
    }
    res.json(AiChatResponseSchema.parse(chat));
  });

  return router;
}
