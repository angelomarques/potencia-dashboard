import type { AiConfig } from "./types";

export const DEFAULT_POTENCIA_AI_BASE_URL = "https://potencia-ai.vercel.app";

export function readAiBaseUrl(): string {
  const raw = process.env.POTENCIA_AI_BASE_URL?.trim();
  return (raw || DEFAULT_POTENCIA_AI_BASE_URL).replace(/\/+$/, "");
}

export function aiConfigured(): boolean {
  return Boolean(process.env.POTENCIA_AI_KEY?.trim());
}

export function readAiConfig(): AiConfig {
  const apiKey = process.env.POTENCIA_AI_KEY?.trim();
  if (!apiKey) {
    throw new Error("Missing env: POTENCIA_AI_KEY");
  }
  return {
    apiKey,
    baseUrl: readAiBaseUrl(),
  };
}
