import type { Filters } from "./filters";
import type { Grain } from "./types";

export const GRAIN_OPTIONS: { value: Grain; label: string }[] = [
  { value: "year", label: "Ano" },
  { value: "quarter", label: "Trim." },
  { value: "month", label: "Mês" },
  { value: "week", label: "Semana" },
  { value: "day", label: "Dia" },
];

const DAY = 86_400_000;

/** Granularidade que mantém o gráfico legível (algumas dezenas a poucas centenas de barras). */
export function autoGrain(filters: Filters, catalogStart = "1974-01-01"): Grain {
  const start = Date.parse(`${filters.from ?? catalogStart}T00:00:00Z`);
  const end = filters.to ? Date.parse(`${filters.to}T00:00:00Z`) : Date.now();
  const days = (end - start) / DAY;
  if (days > 15 * 365) return "year";
  if (days > 3 * 365) return "month";
  if (days > 120) return "week";
  return "day";
}

function iso(d: Date) {
  return d.toISOString().slice(0, 10);
}

/** Intervalo [início, fim] (fim inclusivo) do período que começa em `period`. */
export function periodRange(period: string, grain: Grain): { from: string; to: string } {
  const start = new Date(`${period}T00:00:00Z`);
  const end = new Date(start);
  switch (grain) {
    case "day":
      break;
    case "week":
      end.setUTCDate(end.getUTCDate() + 6);
      break;
    case "month":
      end.setUTCMonth(end.getUTCMonth() + 1, 0);
      break;
    case "quarter":
      end.setUTCMonth(end.getUTCMonth() + 3, 0);
      break;
    case "year":
      end.setUTCFullYear(end.getUTCFullYear() + 1, 0, 0);
      break;
  }
  return { from: iso(start), to: iso(end) };
}

const monthShort = new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" });
const dayShort = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "UTC" });

export function periodLabel(period: string, grain: Grain): string {
  const d = new Date(`${period}T00:00:00Z`);
  const year = d.getUTCFullYear();
  switch (grain) {
    case "year":
      return String(year);
    case "quarter":
      return `T${Math.floor(d.getUTCMonth() / 3) + 1} ${year}`;
    case "month":
      return `${monthShort.format(d).replace(".", "")} ${year}`;
    default:
      return dayShort.format(d);
  }
}

export const GRAIN_NOUN: Record<Grain, string> = {
  day: "dia",
  week: "semana",
  month: "mês",
  quarter: "trimestre",
  year: "ano",
};
