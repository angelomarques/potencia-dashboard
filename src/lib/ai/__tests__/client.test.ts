import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_POTENCIA_AI_BASE_URL,
  PotenciaAiError,
  aiConfigured,
  createAiClient,
  extractCompletionText,
  readAiConfig,
  type AiChatCompletion,
  type AiInstantCompletionInput,
} from "../index";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("potencia-ai config", () => {
  const originalKey = process.env.POTENCIA_AI_KEY;
  const originalBaseUrl = process.env.POTENCIA_AI_BASE_URL;

  beforeEach(() => {
    delete process.env.POTENCIA_AI_KEY;
    delete process.env.POTENCIA_AI_BASE_URL;
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.POTENCIA_AI_KEY;
    else process.env.POTENCIA_AI_KEY = originalKey;
    if (originalBaseUrl === undefined) delete process.env.POTENCIA_AI_BASE_URL;
    else process.env.POTENCIA_AI_BASE_URL = originalBaseUrl;
  });

  it("reports unconfigured and throws when POTENCIA_AI_KEY is missing", () => {
    expect(aiConfigured()).toBe(false);
    expect(() => readAiConfig()).toThrow("Missing env: POTENCIA_AI_KEY");
  });

  it("reads default and custom base URLs with trailing slashes stripped", () => {
    process.env.POTENCIA_AI_KEY = "  test-key  ";
    expect(aiConfigured()).toBe(true);
    expect(readAiConfig()).toEqual({
      apiKey: "test-key",
      baseUrl: DEFAULT_POTENCIA_AI_BASE_URL,
    });

    process.env.POTENCIA_AI_BASE_URL = "https://custom.example.com///";
    expect(readAiConfig()).toEqual({
      apiKey: "test-key",
      baseUrl: "https://custom.example.com",
    });
  });
});

describe("potencia-ai client", () => {
  const originalKey = process.env.POTENCIA_AI_KEY;
  const originalBaseUrl = process.env.POTENCIA_AI_BASE_URL;

  beforeEach(() => {
    delete process.env.POTENCIA_AI_KEY;
    delete process.env.POTENCIA_AI_BASE_URL;
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.POTENCIA_AI_KEY;
    else process.env.POTENCIA_AI_KEY = originalKey;
    if (originalBaseUrl === undefined) delete process.env.POTENCIA_AI_BASE_URL;
    else process.env.POTENCIA_AI_BASE_URL = originalBaseUrl;
  });

  it("calls /api/health without requiring POTENCIA_AI_KEY", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse({ ok: true, app: "Potencia AI" }),
    );
    const client = createAiClient({ fetch: fetchMock });

    const health = await client.health();
    expect(health).toEqual({ ok: true, app: "Potencia AI" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${DEFAULT_POTENCIA_AI_BASE_URL}/api/health`);
    expect(init?.method).toBe("GET");
    expect((init?.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it("sends instant chat completions with bearer auth and max_tokens", async () => {
    const completion: AiChatCompletion = {
      id: "chatcmpl-123",
      object: "chat.completion",
      created: 1_700_000_000,
      model: "openai/gpt-4o-mini",
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: "Hello there!" },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
    };
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(completion));
    const client = createAiClient({
      apiKey: "secret-key",
      baseUrl: "https://ai.example.com/",
      fetch: fetchMock,
    });

    const result = await client.complete({
      provider: "openrouter",
      model: "openai/gpt-4o-mini",
      temperature: 0.2,
      maxTokens: 64,
      messages: [{ role: "user", content: "Hello" }],
    });

    expect(result).toEqual(completion);
    expect(extractCompletionText(result)).toBe("Hello there!");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://ai.example.com/api/v1/chat/completions");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer secret-key",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      mode: "instant",
      provider: "openrouter",
      model: "openai/gpt-4o-mini",
      temperature: 0.2,
      max_tokens: 64,
      messages: [{ role: "user", content: "Hello" }],
    });
  });

  it("rejects coding-agent in instant mode without calling fetch", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = createAiClient({ apiKey: "secret-key", fetch: fetchMock });

    await expect(
      client.complete({
        provider: "coding-agent" as unknown as AiInstantCompletionInput["provider"],
        model: "default",
        messages: [{ role: "user", content: "hi" }],
      }),
    ).rejects.toMatchObject({
      name: "PotenciaAiError",
      code: "mode_not_allowed",
      status: 400,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("enqueues queued jobs with idempotency key and extensions", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse({ id: "job_1", status: "pending" }, 202),
    );
    const client = createAiClient({ apiKey: "secret-key", fetch: fetchMock });

    const job = await client.enqueue({
      provider: "coding-agent",
      model: "claude-sonnet",
      idempotencyKey: "idem-123",
      extensions: { workspaceRoot: "/repo", instructions: "Run tests" },
      messages: [{ role: "user", content: "Fix bug" }],
    });

    expect(job).toEqual({ id: "job_1", status: "pending" });
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer secret-key",
      "Idempotency-Key": "idem-123",
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      mode: "queued",
      provider: "coding-agent",
      model: "claude-sonnet",
      idempotencyKey: "idem-123",
      extensions: { workspaceRoot: "/repo", instructions: "Run tests" },
      messages: [{ role: "user", content: "Fix bug" }],
    });
  });

  it("URL-encodes jobId on getJob and parses Potencia AI error envelopes", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse(
        { error: { code: "not_found", message: "job not found" } },
        404,
      ),
    );
    const client = createAiClient({ apiKey: "secret-key", fetch: fetchMock });

    await expect(client.getJob("job/with space")).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof PotenciaAiError &&
        err.code === "not_found" &&
        err.status === 404 &&
        err.message === "job not found",
    );
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `${DEFAULT_POTENCIA_AI_BASE_URL}/api/v1/jobs/job%2Fwith%20space`,
    );
  });

  it("handles non-JSON error responses gracefully", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () => new Response("Bad Gateway", { status: 502 }),
    );
    const client = createAiClient({ apiKey: "secret-key", fetch: fetchMock });

    await expect(client.getJob("job_1")).rejects.toMatchObject({
      name: "PotenciaAiError",
      code: "internal",
      status: 502,
      message: "Potencia AI request failed (502)",
    });
  });

  it("polls waitForJob until terminal status", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ id: "job_2", status: "pending" }))
      .mockResolvedValueOnce(jsonResponse({ id: "job_2", status: "claimed" }))
      .mockResolvedValueOnce(
        jsonResponse({ id: "job_2", status: "succeeded", result: { ok: true } }),
      );
    const client = createAiClient({ apiKey: "secret-key", fetch: fetchMock });

    const job = await client.waitForJob<{ ok: boolean }>("job_2", {
      intervalMs: 1,
      timeoutMs: 2_000,
    });
    expect(job).toEqual({
      id: "job_2",
      status: "succeeded",
      result: { ok: true },
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("times out waitForJob when job stays pending", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse({ id: "job_3", status: "pending" }),
    );
    const client = createAiClient({ apiKey: "secret-key", fetch: fetchMock });

    await expect(
      client.waitForJob("job_3", { intervalMs: 20, timeoutMs: 30 }),
    ).rejects.toMatchObject({
      name: "PotenciaAiError",
      code: "timeout",
      status: 408,
    });
  });

  it("throws when POTENCIA_AI_KEY is missing on authenticated call", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = createAiClient({ fetch: fetchMock });

    await expect(client.getJob("job_1")).rejects.toThrow(
      "Missing env: POTENCIA_AI_KEY",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
