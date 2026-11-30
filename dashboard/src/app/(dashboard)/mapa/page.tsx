"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

import { Skeleton } from "@/components/ui/panel";
import { Segmented } from "@/components/ui/segmented";
import { useFilteredApi } from "@/lib/api";
import { formatInt } from "@/lib/format";
import type { DensityCell, QuakePoint } from "@/lib/types";

// MapLibre depende de window/WebGL: carrega só no navegador.
const QuakeMap = dynamic(() => import("@/components/map/quake-map"), {
  ssr: false,
  loading: () => <Skeleton className="h-full" />,
});

type Mode = "points" | "density";

const LIMITS = [
  { value: "1000", label: "1 mil" },
  { value: "3000", label: "3 mil" },
  { value: "10000", label: "10 mil" },
] as const;

export default function MapPage() {
  const [mode, setMode] = useState<Mode>("points");
  const [limit, setLimit] = useState<(typeof LIMITS)[number]["value"]>("3000");

  const points = useFilteredApi<{ points: QuakePoint[] }>("map", { mode: "points", limit });
  const density = useFilteredApi<{ cells: DensityCell[] }>("map", { mode: "density", cell: 2 });
  const active = mode === "points" ? points : density;
  const shown = mode === "points" ? points.data?.points.length : density.data?.cells.reduce((s, c) => s + c.events, 0);

  return (
    <div className="mx-auto flex h-full max-w-[1600px] flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Camada"
            size="md"
            value={mode}
            onChange={setMode}
            options={[
              { value: "points", label: "Eventos" },
              { value: "density", label: "Densidade" },
            ]}
          />
          {mode === "points" && (
            <Segmented label="Quantidade de eventos" value={limit} onChange={setLimit} options={LIMITS} />
          )}
        </div>
        <p className="text-xs text-muted" aria-live="polite">
          {active.isFetching ? "Carregando…" : mode === "points"
            ? `${formatInt(shown)} eventos mais fortes do filtro`
            : `${formatInt(shown)} eventos em células de 2°`}
        </p>
      </div>

      <div className="relative min-h-[480px] flex-1 overflow-hidden rounded-xl border border-line bg-surface">
        {active.error ? (
          <p className="p-6 text-sm text-critical" role="alert">{active.error.message}</p>
        ) : (
          <QuakeMap mode={mode} points={points.data?.points ?? []} cells={density.data?.cells ?? []} />
        )}
        <Legend mode={mode} />
      </div>
    </div>
  );
}

function Legend({ mode }: { mode: Mode }) {
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg border border-line bg-surface/95 px-3 py-2.5 text-xs shadow-sm backdrop-blur">
      {mode === "points" ? (
        <>
          <p className="mb-1.5 font-semibold text-fg">Profundidade</p>
          {[
            ["var(--series-1)", "Rasa (< 70 km)"],
            ["var(--series-2)", "Intermediária"],
            ["var(--series-3)", "Profunda (> 300 km)"],
          ].map(([color, label]) => (
            <p key={label} className="flex items-center gap-2 text-fg-2">
              <span className="size-2.5 rounded-full" style={{ background: color }} /> {label}
            </p>
          ))}
          <p className="mt-2 flex items-end gap-2 text-fg-2">
            {[5, 6, 7, 8].map((m, i) => (
              <span key={m} className="flex flex-col items-center gap-1">
                <span className="rounded-full border border-[var(--axis)]" style={{ width: 4 + i * 5, height: 4 + i * 5 }} />
                M{m}
              </span>
            ))}
          </p>
        </>
      ) : (
        <>
          <p className="mb-1.5 font-semibold text-fg">Concentração de eventos</p>
          <div className="h-2 w-36 rounded-full" style={{ background: "linear-gradient(90deg, var(--seq-0), var(--seq-1))" }} />
          <p className="mt-1 flex justify-between text-muted">
            <span>menor</span>
            <span>maior</span>
          </p>
        </>
      )}
    </div>
  );
}
