import * as SecureStore from "expo-secure-store";
import {
  HOME_METRIC_KINDS,
  type HomeMetricCardConfig,
  type HomeMetricKind,
  type LeadOutreachMetrics,
} from "./types";

const CARDS_KEY = "potencia.home.metric-cards";

export const DEFAULT_HOME_METRIC_CARDS: HomeMetricCardConfig[] = [
  {
    id: "approached-7d",
    kind: "leads_approached_last_7_days",
    enabled: true,
  },
  {
    id: "converted-sales",
    kind: "leads_converted_to_sales",
    enabled: true,
  },
];

function isHomeMetricKind(value: unknown): value is HomeMetricKind {
  return (
    typeof value === "string" &&
    (HOME_METRIC_KINDS as readonly string[]).includes(value)
  );
}

export function parseHomeMetricCards(raw: unknown): HomeMetricCardConfig[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_HOME_METRIC_CARDS;
  }
  const parsed: HomeMetricCardConfig[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const record = item as Record<string, unknown>;
    if (typeof record.id !== "string" || !isHomeMetricKind(record.kind)) {
      continue;
    }
    parsed.push({
      id: record.id,
      kind: record.kind,
      enabled: record.enabled !== false,
    });
  }
  return parsed.length > 0 ? parsed : DEFAULT_HOME_METRIC_CARDS;
}

export function parseLeadOutreachMetrics(
  raw: unknown,
): LeadOutreachMetrics | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const metrics = record.metrics;
  if (!metrics || typeof metrics !== "object") {
    return null;
  }
  const body = metrics as Record<string, unknown>;
  if (
    typeof body.approachedLast7Days !== "number" ||
    typeof body.convertedToSales !== "number"
  ) {
    return null;
  }
  return {
    windowDays: 7,
    approachedLast7Days: body.approachedLast7Days,
    convertedToSales: body.convertedToSales,
  };
}

export function metricValue(
  kind: HomeMetricKind,
  metrics: LeadOutreachMetrics,
): number {
  switch (kind) {
    case "leads_approached_last_7_days":
      return metrics.approachedLast7Days;
    case "leads_converted_to_sales":
      return metrics.convertedToSales;
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export function metricCopy(kind: HomeMetricKind): {
  title: string;
  hint: string;
} {
  switch (kind) {
    case "leads_approached_last_7_days":
      return { title: "Approached", hint: "Last 7 days" };
    case "leads_converted_to_sales":
      return { title: "Converted", hint: "Won / sales" };
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export function readHomeMetricCards(): HomeMetricCardConfig[] {
  try {
    const raw = SecureStore.getItem(CARDS_KEY);
    if (!raw) {
      return DEFAULT_HOME_METRIC_CARDS;
    }
    return parseHomeMetricCards(JSON.parse(raw) as unknown);
  } catch {
    return DEFAULT_HOME_METRIC_CARDS;
  }
}

export function persistHomeMetricCards(cards: HomeMetricCardConfig[]): void {
  void SecureStore.setItemAsync(CARDS_KEY, JSON.stringify(cards));
}
