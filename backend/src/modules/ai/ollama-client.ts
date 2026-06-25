import { logger } from "../../config/logger.js";

export interface OllamaChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface OllamaChatOptions {
  /** Force JSON output. Ollama enforces well-formed JSON when "json". */
  format?: "json";
  /** Sampling controls. */
  temperature?: number;
  /** Hard cap on tokens. */
  numPredict?: number;
  /**
   * Context window size (tokens). Ollama computes prompt-eval over the whole
   * configured context; a model whose Modelfile sets a large num_ctx (qwen2.5
   * ships up to 32k) pays for it on every call even with a short prompt. Pinning
   * a tight window is the biggest CPU-bound latency lever. Omit = Ollama default.
   */
  numCtx?: number;
  /** Per-request timeout (ms). */
  timeoutMs?: number;
  /**
   * How long Ollama keeps the model resident in RAM after this call.
   * -1 = keep loaded forever (no cold-start on next trigger). Default -1.
   */
  keepAlive?: number | string;
}

export interface OllamaChatResult {
  content: string;
  totalDurationMs: number;
  model: string;
}

export interface OllamaModelMeta {
  name: string;
  size: number;
  parameterSize: string;
  modifiedAt: string;
}

export class OllamaClient {
  constructor(
    private baseUrl: string,
    public model: string
  ) {}

  setModel(model: string): void {
    this.model = model;
  }

  async listModels(): Promise<OllamaModelMeta[]> {
    const res = await fetch(`${this.baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      throw new Error(`Ollama HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      models?: Array<{
        name: string;
        size: number;
        modified_at: string;
        details?: { parameter_size?: string };
      }>;
    };
    return (json.models ?? []).map((m) => ({
      name: m.name,
      size: m.size,
      parameterSize: m.details?.parameter_size ?? "",
      modifiedAt: m.modified_at,
    }));
  }

  async chat(messages: OllamaChatMessage[], opts: OllamaChatOptions = {}): Promise<OllamaChatResult> {
    const body: Record<string, unknown> = {
      model: this.model,
      messages,
      stream: false,
      options: {
        temperature: opts.temperature ?? 0.3,
        num_predict: opts.numPredict ?? 256,
        ...(opts.numCtx ? { num_ctx: opts.numCtx } : {}),
      },
      // Pin the model in RAM so live triggers don't pay a cold-start.
      keep_alive: opts.keepAlive ?? -1,
    };
    if (opts.format) body.format = opts.format;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 30_000);

    try {
      const res = await fetch(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Ollama HTTP ${res.status}: ${text.slice(0, 200)}`);
      }

      const json = (await res.json()) as {
        message?: { content?: string };
        total_duration?: number;
        model?: string;
      };

      return {
        content: json.message?.content ?? "",
        totalDurationMs: Math.round((json.total_duration ?? 0) / 1_000_000),
        model: json.model ?? this.model,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(2000),
      });
      return res.ok;
    } catch (err) {
      logger.debug({ err: (err as Error).message }, "Ollama health check failed");
      return false;
    }
  }
}
