export type AiInstantProvider = "openrouter" | "nvidia" | "gemini-vertex";
export type AiProvider = AiInstantProvider | "coding-agent";
export type AiMode = "instant" | "queued";
export type AiMessageRole = "system" | "user" | "assistant";

export type AiMessage = {
  role: AiMessageRole;
  content: string;
};

export type AiExtensions = {
  workspaceRoot?: string;
  instructions?: string;
};

export type AiCompletionBaseInput = {
  model: string;
  messages: AiMessage[];
  temperature?: number;
  /** Mapped to `max_tokens` in the Potencia AI request payload. */
  maxTokens?: number;
  extensions?: AiExtensions;
};

export type AiInstantCompletionInput = AiCompletionBaseInput & {
  provider: AiInstantProvider;
};

export type AiQueuedCompletionInput = AiCompletionBaseInput & {
  provider: AiProvider;
  /** Sent as both `Idempotency-Key` header and `idempotencyKey` body field. */
  idempotencyKey?: string;
};

export type AiChatCompletionChoice = {
  index: number;
  message: {
    role: string;
    content: string | null;
  };
  finish_reason: string | null;
};

export type AiChatCompletionUsage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
};

export type AiChatCompletion = {
  id: string;
  object: "chat.completion" | string;
  created: number;
  model: string;
  choices: AiChatCompletionChoice[];
  usage?: AiChatCompletionUsage;
};

export type AiJobStatus = "pending" | "claimed" | "succeeded" | "failed";

export type AiJob<TResult = AiChatCompletion> = {
  id: string;
  status: AiJobStatus;
  provider?: AiProvider | string;
  model?: string;
  result?: TResult | null;
  error?: { code?: string; message?: string } | string | null;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
};

export type AiHealthResponse = {
  ok: boolean;
  app?: string;
  nodeEnv?: string;
};

export type AiErrorCode =
  | "bad_request"
  | "unauthorized"
  | "mode_not_allowed"
  | "not_found"
  | "conflict"
  | "worker_mismatch"
  | "lease_expired"
  | "provider_error"
  | "timeout"
  | "internal";

export type AiConfig = {
  apiKey: string;
  baseUrl: string;
};

export type AiRequestOptions = {
  signal?: AbortSignal;
  timeoutMs?: number;
};

export type AiWaitForJobOptions = {
  intervalMs?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
};

export type AiClientOptions = {
  apiKey?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  defaultTimeoutMs?: number;
};

export type AiClient = {
  health: (options?: AiRequestOptions) => Promise<AiHealthResponse>;
  complete: (
    input: AiInstantCompletionInput,
    options?: AiRequestOptions,
  ) => Promise<AiChatCompletion>;
  enqueue: (
    input: AiQueuedCompletionInput,
    options?: AiRequestOptions,
  ) => Promise<AiJob>;
  getJob: <TResult = AiChatCompletion>(
    jobId: string,
    options?: AiRequestOptions,
  ) => Promise<AiJob<TResult>>;
  waitForJob: <TResult = AiChatCompletion>(
    jobId: string,
    options?: AiWaitForJobOptions,
  ) => Promise<AiJob<TResult>>;
};

export class PotenciaAiError extends Error {
  readonly code: AiErrorCode | string;
  readonly status: number;
  readonly details?: unknown;

  constructor(
    code: AiErrorCode | string,
    status: number,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "PotenciaAiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
