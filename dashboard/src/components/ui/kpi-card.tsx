import clsx from "clsx";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";

import { formatPercent } from "@/lib/format";

interface KpiCardProps {
  label: string;
  value: string;
  hint?: React.ReactNode;
  /** Valor do período anterior de mesma duração, para a variação. */
  current?: number | null;
  previous?: number | null;
  spark?: number[];
  loading?: boolean;
}

export function KpiCard({ label, value, hint, current, previous, spark, loading }: KpiCardProps) {
  const delta =
    current !== undefined && current !== null && previous !== undefined && previous !== null && previous > 0
      ? (100 * (current - previous)) / previous
      : null;

  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-surface p-4">
      <span className="text-xs font-medium text-muted">{label}</span>
      <div className="mt-1 flex items-end justify-between gap-3">
        {loading ? (
          <div className="mt-1 h-8 w-24 animate-pulse rounded bg-surface-2" />
        ) : (
          <span className="shrink-0 text-2xl font-semibold tracking-tight text-fg" title={value}>
            {value}
          </span>
        )}
        {!loading && spark && spark.length > 1 && <Sparkline values={spark} />}
      </div>
      <div className="mt-auto min-w-0 pt-2 text-xs text-fg-2">
        {delta !== null ? <Delta value={delta} /> : hint && <span className="block truncate" title={typeof hint === "string" ? hint : undefined}>{hint}</span>}
      </div>
    </div>
  );
}

/** Variação contra o período anterior. Mais terremotos não é "bom" nem "ruim": cor neutra. */
function Delta({ value }: { value: number }) {
  const Icon = Math.abs(value) < 0.5 ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-0.5 font-medium text-fg-2" title="Variação contra o período anterior de mesma duração">
      <Icon size={14} aria-hidden />
      {value > 0 ? "+" : ""}
      {formatPercent(value, 0)} <span className="font-normal text-muted">vs. anterior</span>
    </span>
  );
}

function Sparkline({ values }: { values: number[] }) {
  const w = 64;
  const h = 26;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const step = w / (values.length - 1);
  const y = (v: number) => h - 2 - ((v - min) / (max - min || 1)) * (h - 4);
  const d = values.map((v, i) => `${i ? "L" : "M"}${(i * step).toFixed(1)},${y(v).toFixed(1)}`).join("");
  return (
    <svg width={w} height={h} preserveAspectRatio="none" viewBox={`0 0 ${w} ${h}`} aria-hidden className={clsx("mb-1 min-w-0 overflow-visible")}>
      <path d={d} fill="none" stroke="var(--series-1)" strokeWidth={1.5} strokeLinejoin="round" />
      <circle cx={w} cy={y(values[values.length - 1] ?? 0)} r={2.5} fill="var(--series-1)" />
    </svg>
  );
}
