import { logger } from "../../config/logger.js";
import type { Env } from "../../config/env.js";
import type { ObsClient } from "../obs/obs-client.js";
import type { DashboardStateStore } from "../state/dashboard-state-store.js";
import type { ObsRequestMapper } from "../obs/obs-request-mapper.js";
import {
  parseTextSourceContent,
  isSubtitleFresh,
  parseChatStatus,
} from "./ai-bridge-parser.js";

const RECENT_HISTORY_MAX = 20;

export class AiBridgeService {
  private mapper: ObsRequestMapper;
  private timer: ReturnType<typeof setInterval> | null = null;
  private env: Env;

  constructor(env: Env, obsClient: ObsClient, private store: DashboardStateStore) {
    this.env = env;
    this.mapper = obsClient.mapper;
  }

  start(): void {
    if (this.timer) return;

    this.timer = setInterval(() => {
      this._poll().catch((err) => logger.debug({ err: err?.message }, "AI bridge poll failed"));
    }, this.env.AI_BRIDGE_POLL_INTERVAL_MS);

    logger.info({ intervalMs: this.env.AI_BRIDGE_POLL_INTERVAL_MS }, "AI bridge service started");
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async _poll(): Promise<void> {
    await Promise.allSettled([this._pollSubtitle(), this._pollChat()]);
  }

  private async _pollSubtitle(): Promise<void> {
    const sourceName = this.env.OBS_SUBTITLE_SOURCE;
    let settings: Record<string, unknown>;
    try {
      settings = await this.mapper.getInputSettings(sourceName);
    } catch {
      return; // source not found — silently skip
    }

    const text = parseTextSourceContent(settings);
    const prev = this.store.getAiSubtitle();
    const now = Date.now();

    const lastChangedAt = prev?.text !== text ? now : (prev?.lastChangedAt ?? now);

    this.store.setAiSubtitle({
      sourceName,
      text,
      lastChangedAt,
      lastObservedAt: now,
      isFresh: isSubtitleFresh(lastChangedAt, 30_000),
    });
  }

  private async _pollChat(): Promise<void> {
    const questionSourceName = this.env.OBS_AI_QUESTION_SOURCE;
    const answerSourceName = this.env.OBS_AI_ANSWER_SOURCE;
    const statusSourceName = this.env.OBS_AI_STATUS_SOURCE || undefined;

    let questionSettings: Record<string, unknown>;
    let answerSettings: Record<string, unknown>;
    try {
      [questionSettings, answerSettings] = await Promise.all([
        this.mapper.getInputSettings(questionSourceName),
        this.mapper.getInputSettings(answerSourceName),
      ]);
    } catch {
      return;
    }

    let statusRaw = "idle";
    if (statusSourceName) {
      try {
        const s = await this.mapper.getInputSettings(statusSourceName);
        statusRaw = parseTextSourceContent(s);
      } catch {
        // optional source
      }
    }

    const question = parseTextSourceContent(questionSettings);
    const answer = parseTextSourceContent(answerSettings);
    const status = parseChatStatus(statusRaw);
    const prev = this.store.getAiChat();
    const now = Date.now();

    const lastChangedAt =
      prev?.question !== question || prev?.answer !== answer ? now : (prev?.lastChangedAt ?? now);

    // Append to history only when answer is ready and the Q+A pair is new
    const recentHistory = prev?.recentHistory ? [...prev.recentHistory] : [];
    if (
      status === "ready" &&
      question.trim() &&
      answer.trim() &&
      (prev?.question !== question || prev?.answer !== answer)
    ) {
      recentHistory.push({ question, answer, observedAt: now });
      if (recentHistory.length > RECENT_HISTORY_MAX) {
        recentHistory.splice(0, recentHistory.length - RECENT_HISTORY_MAX);
      }
    }

    this.store.setAiChat({
      questionSourceName,
      answerSourceName,
      statusSourceName,
      question,
      answer,
      status,
      lastChangedAt,
      lastObservedAt: now,
      recentHistory,
    });
  }
}
