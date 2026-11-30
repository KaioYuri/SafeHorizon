"use client";

import clsx from "clsx";

import { DEPTH_LABELS, formatDecimal, formatInt, formatPercent } from "@/lib/format";
import type { DepthClass } from "@/lib/filters";
import type { DepthClassRow } from "@/lib/types";

const COLOR: Record<string, string> = {
  shallow: "var(--series-1)",
  intermediate: "var(--series-2)",
  deep: "var(--series-3)",
};

interface Props {
  rows: DepthClassRow[];
  selected: DepthClass[];
  onToggle: (depth: DepthClass) => void;
}

/**
 * Parte-do-todo com três classes: uma barra segmentada com rótulos diretos lê
 * melhor que uma rosca, e cada segmento funciona como filtro.
 */
export function DepthSplit({ rows, selected, onToggle }: Props) {
  const any = selected.length > 0;
  return (
    <div>
      <div className="flex h-9 w-full gap-0.5 overflow-hidden rounded-lg" role="list">
        {rows.map((r) => (
          <button
            key={r.depthClass}
            type="button"
            role="listitem"
            onClick={() => onToggle(r.depthClass as DepthClass)}
            title={`${DEPTH_LABELS[r.depthClass]}: ${formatInt(r.events)} eventos (${formatPercent(r.pct)})`}
            aria-label={`${DEPTH_LABELS[r.depthClass]}: ${formatPercent(r.pct)}. Clique para filtrar.`}
            className={clsx("h-full min-w-1 transition-opacity", any && !selected.includes(r.depthClass as DepthClass) && "opacity-35")}
            style={{ width: `${r.pct}%`, background: COLOR[r.depthClass] }}
          />
        ))}
      </div>
      <ul className="mt-4 space-y-2.5">
        {rows.map((r) => (
          <li key={r.depthClass} className="flex items-center gap-2.5 text-sm">
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: COLOR[r.depthClass] }} aria-hidden />
            <span className="min-w-0 flex-1 truncate text-fg-2">{DEPTH_LABELS[r.depthClass]}</span>
            <span className="tnum font-semibold">{formatPercent(r.pct)}</span>
            <span className="tnum w-20 text-right text-xs text-muted">{formatInt(r.events)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[11px] leading-snug text-muted">
        Magnitude média:{" "}
        {rows.map((r, i) => (
          <span key={r.depthClass}>
            {i > 0 && " · "}
            {DEPTH_LABELS[r.depthClass]?.split(" ")[0]} M{formatDecimal(r.avgMagnitude, 2)}
          </span>
        ))}
      </p>
    </div>
  );
}
