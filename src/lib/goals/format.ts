import { formatBrl, parseBrlToCents } from "@/lib/finance/money";
import type { GoalMeasure, GoalPeriod, GoalTracking } from "./types";

export function unitLabel(tracking: GoalTracking): string {
  if (tracking.kind === "check") return "done";
  if (tracking.measure.kind === "money") return tracking.measure.currency;
  return tracking.measure.noun;
}

function formatUsd(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const dollars = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  const grouped = String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}$${grouped}.${frac}`;
}

export function formatMinor(measure: GoalMeasure, minor: number): string {
  switch (measure.kind) {
    case "money":
      return measure.currency === "BRL" ? formatBrl(minor) : formatUsd(minor);
    case "count":
      return String(minor);
    default: {
      const _never: never = measure;
      return _never;
    }
  }
}

export function formatProgressLabel(
  tracking: GoalTracking,
  loggedMinor: number,
  targetMinor: number,
): string {
  if (tracking.kind === "check") return loggedMinor >= 1 ? "Done" : "Open";
  if (tracking.measure.kind === "money") {
    return `${formatMinor(tracking.measure, loggedMinor)} / ${formatMinor(tracking.measure, targetMinor)}`;
  }
  return `${loggedMinor} / ${targetMinor} ${tracking.measure.noun}`;
}

export function periodLabel(period: GoalPeriod): string {
  switch (period.kind) {
    case "day":
      return period.date;
    case "month":
      return period.yearMonth;
    case "year":
      return String(period.year);
    default: {
      const _never: never = period;
      return _never;
    }
  }
}

export function parseLogAmount(raw: string, measure: GoalMeasure): number | null {
  const trimmed = raw.trim();
  if (measure.kind === "count") {
    if (!/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    return n > 0 ? n : null;
  }
  if (measure.currency === "BRL") return parseBrlToCents(trimmed);
  const usd = trimmed.replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(usd)) return null;
  const [whole, frac = ""] = usd.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return cents > 0 ? cents : null;
}
