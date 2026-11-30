const locale = "pt-BR";

const integer = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });

export function formatInt(value: number | null | undefined): string {
  return value === null || value === undefined ? "–" : integer.format(value);
}

export function formatCompact(value: number | null | undefined): string {
  return value === null || value === undefined ? "–" : compact.format(value);
}

export function formatDecimal(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "–";
  return value.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function formatMagnitude(value: number | null | undefined): string {
  return value === null || value === undefined ? "–" : `M${formatDecimal(value, 1)}`;
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "–";
  return `${formatDecimal(value, digits)}%`;
}

/** Probabilidade (0–1) com os extremos legíveis em vez de "100,0%". */
export function formatProbability(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return "–";
  if (p >= 0.9995) return "> 99,9%";
  if (p > 0 && p < 0.001) return "< 0,1%";
  return formatPercent(p * 100, 1);
}

export function formatYears(years: number | null | undefined): string {
  if (years === null || years === undefined || !Number.isFinite(years)) return "–";
  if (years < 1 / 365.25) return `${formatDecimal(years * 8766, 1)} h`;
  if (years < 1) return `${formatDecimal(years * 365.25, 1)} dias`;
  return `${formatDecimal(years, years < 10 ? 1 : 0)} anos`;
}

/** 1 megaton de TNT = 4,184 × 10^15 J. */
export function formatEnergy(joules: number | null | undefined): string {
  if (joules === null || joules === undefined) return "–";
  const megatons = joules / 4.184e15;
  return `${formatCompact(megatons)} Mt`;
}

const dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
const dateTimeFmt = new Intl.DateTimeFormat(locale, {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "UTC",
});
const monthFmt = new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" });

export function formatDate(value: string | Date | null | undefined): string {
  return value ? dateFmt.format(new Date(value)) : "–";
}

export function formatDateTime(value: string | Date | null | undefined): string {
  return value ? `${dateTimeFmt.format(new Date(value))} UTC` : "–";
}

export function formatMonth(value: string | Date): string {
  return monthFmt.format(new Date(value));
}

export function formatRelative(value: string | Date | null | undefined): string {
  if (!value) return "–";
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `há ${hours} h`;
  return `há ${Math.round(hours / 24)} dias`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "–";
  if (seconds < 60) return `${formatDecimal(seconds, seconds < 10 ? 1 : 0)} s`;
  const m = Math.floor(seconds / 60);
  return `${m} min ${Math.round(seconds % 60)} s`;
}

export const DEPTH_LABELS: Record<string, string> = {
  shallow: "Rasa (< 70 km)",
  intermediate: "Intermediária (70–300 km)",
  deep: "Profunda (> 300 km)",
};

export const DEPTH_SHORT: Record<string, string> = {
  shallow: "Rasa",
  intermediate: "Intermediária",
  deep: "Profunda",
};

export const MODEL_LABELS: Record<string, string> = {
  climatology: "Climatologia",
  ets: "ETS amortecido",
  gradient_boosting: "Gradient boosting",
  prophet: "Prophet",
};
