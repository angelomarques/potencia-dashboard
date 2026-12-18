import "server-only";

import { readAiBaseUrl, readAiConfig } from "./config";
import {
  PotenciaAiError,
  type AiChatCompletion,
  type AiClient,
  type AiClientOptions,
  type AiHealthResponse,
  type AiInstantCompletionInput,
  type AiJob,
  type AiQueuedCompletionInput,
  type AiRequestOptions,
  type AiWaitForJobOptions,
} from "./types";

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_POLL_INTERVAL_MS = 1_000;

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function buildSignal(
  signal: AbortSignal | undefined,
  timeoutMs: number | undefined,
): AbortSignal | undefined {
  const signals: AbortSignal[] = [];
  if (signal) signals.push(signal);
  if (timeoutMs !== undefined && timeoutMs > 0) {
    signals.push(AbortSignal.timeout(timeoutMs));
  }
  if (signals.length === 0) return undefined;
  if (signals.length === 1) return signals[0];
  return AbortSignal.any(signals);
}

function extractApiError(
  body: unknown,
  status: number,
  fallbackMessage: string,
): PotenciaAiError {
  if (body && typeof body === "object" && "error" in body) {
    const err = (body as { error?: unknown }).error;
    if (err && typeof err === "object") {
      const record = err as { code?: unknown; message?: unknown };
      const code =
        typeof record.code === "string" && record.code
          ? record.code
          : status === 401
            ? "unauthorized"
            : "internal";
      const message =
        typeof record.message === "string" && record.message
          ? record.message
          : fallbackMessage;
      return new PotenciaAiError(code, status, message, body);
    }
  }
  const code =
    status === 400
      ? "bad_request"
      : status === 401
        ? "unauthorized"
        : status === 404
          ? "not_found"
          : status === 409
            ? "conflict"
            : status === 408 || status === 504
              ? "timeout"
              : "internal";
  return new PotenciaAiError(code, status, fallbackMessage, body);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(
      signal.reason instanceof Error
        ? signal.reason
        : new DOMException("Aborted", "AbortError"),
    );
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(
        signal?.reason instanceof Error
          ? signal.reason
          : new DOMException("Aborted", "AbortError"),
      );
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function serializeCompletionBody(
  mode: "instant" | "queued",
  input: AiInstantCompletionInput | AiQueuedCompletionInput,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    mode,
    provider: input.provider,
    model: input.model,
    messages: input.messages,
  };
  if (input.temperature !== undefined) {
    payload.temperature = input.temperature;
  }
  if (input.maxTokens !== undefined) {
    payload.max_tokens = input.maxTokens;
  }
  if (input.extensions !== undefined) {
    payload.extensions = input.extensions;
  }
  if ("idempotencyKey" in input && input.idempotencyKey !== undefined) {
    payload.idempotencyKey = input.idempotencyKey;
  }
  return payload;
}

export function extractCompletionText(completion: AiChatCompletion): string {
  return completion.choices[0]?.message?.content ?? "";
}

export function createAiClient(clientOptions: AiClientOptions = {}): AiClient {
  const fetchImpl = clientOptions.fetch ?? fetch;
  const defaultTimeoutMs = clientOptions.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;

  function resolveBaseUrl(): string {
    return clientOptions.baseUrl
      ? normalizeBaseUrl(clientOptions.baseUrl)
      : readAiBaseUrl();
  }

  function resolveAuth(): { apiKey: string; baseUrl: string } {
    if (clientOptions.apiKey !== undefined) {
      const apiKey = clientOptions.apiKey.trim();
      if (!apiKey) {
        throw new Error("Missing env: POTENCIA_AI_KEY");
      }
      return { apiKey, baseUrl: resolveBaseUrl() };
    }
    const config = readAiConfig();
    return {
      apiKey: config.apiKey,
      baseUrl: clientOptions.baseUrl
        ? normalizeBaseUrl(clientOptions.baseUrl)
        : config.baseUrl,
    };
  }

  async function requestJson<T>(
    path: string,
    init: {
      method: "GET" | "POST";
      auth: boolean;
      body?: Record<string, unknown>;
      headers?: Record<string, string>;
      options?: AiRequestOptions;
    },
  ): Promise<T> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...init.headers,
    };
    let baseUrl: string;
    if (init.auth) {
      const auth = resolveAuth();
      baseUrl = auth.baseUrl;
      headers.Authorization = `Bearer ${auth.apiKey}`;
    } else {
      baseUrl = resolveBaseUrl();
    }
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const timeoutMs = init.options?.timeoutMs ?? defaultTimeoutMs;
    const response = await fetchImpl(`${baseUrl}${path}`, {
      method: init.method,
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: buildSignal(init.options?.signal, timeoutMs),
    });

    const parsed: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      throw extractApiError(
        parsed,
        response.status,
        `Potencia AI request failed (${response.status})`,
      );
    }
    return parsed as T;
  }

  const client: AiClient = {
    async health(options) {
      return requestJson<AiHealthResponse>("/api/health", {
        method: "GET",
        auth: false,
        options,
      });
    },

    async complete(input, options) {
      if ((input.provider as string) === "coding-agent") {
        throw new PotenciaAiError(
          "mode_not_allowed",
          400,
          'Provider "coding-agent" is queued only; use enqueue() instead.',
        );
      }
      return requestJson<AiChatCompletion>("/api/v1/chat/completions", {
        method: "POST",
        auth: true,
        body: serializeCompletionBody("instant", input),
        options,
      });
    },

    async enqueue(input, options) {
      const headers: Record<string, string> = {};
      if (input.idempotencyKey) {
        headers["Idempotency-Key"] = input.idempotencyKey;
      }
      return requestJson<AiJob>("/api/v1/chat/completions", {
        method: "POST",
        auth: true,
        headers,
        body: serializeCompletionBody("queued", input),
        options,
      });
    },

    async getJob<TResult = AiChatCompletion>(
      jobId: string,
      options?: AiRequestOptions,
    ) {
      return requestJson<AiJob<TResult>>(
        `/api/v1/jobs/${encodeURIComponent(jobId)}`,
        {
          method: "GET",
          auth: true,
          options,
        },
      );
    },

    async waitForJob<TResult = AiChatCompletion>(
      jobId: string,
      options: AiWaitForJobOptions = {},
    ) {
      const intervalMs = options.intervalMs ?? DEFAULT_POLL_INTERVAL_MS;
      const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;
      const deadline = Date.now() + timeoutMs;

      while (true) {
        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) {
          throw new PotenciaAiError(
            "timeout",
            408,
            `Timed out waiting for Potencia AI job ${jobId} after ${timeoutMs}ms`,
          );
        }
        const job = await client.getJob<TResult>(jobId, {
          signal: options.signal,
          timeoutMs: remainingMs,
        });
        if (job.status === "succeeded" || job.status === "failed") {
          return job;
        }
        const nextDelay = Math.min(intervalMs, deadline - Date.now());
        if (nextDelay <= 0) {
          throw new PotenciaAiError(
            "timeout",
            408,
            `Timed out waiting for Potencia AI job ${jobId} after ${timeoutMs}ms`,
          );
        }
        await sleep(nextDelay, options.signal);
      }
    },
  };

  return client;
}

export const ai: AiClient = createAiClient();
