"use client";

import { ExternalLink } from "lucide-react";
import { useState } from "react";

import { ActivityChart, ActivityTable } from "@/components/charts/activity-chart";
import { CalendarHeatmap } from "@/components/charts/calendar-heatmap";
import { RegionBars, RegionTable } from "@/components/charts/region-bars";
import { DepthSplit } from "@/components/depth-split";
import { KpiCard } from "@/components/ui/kpi-card";
import { Magnitude, usgsEventUrl } from "@/components/ui/magnitude";
import { Panel } from "@/components/ui/panel";
import { Segmented } from "@/components/ui/segmented";
import { useFilters } from "@/hooks/use-filters";
import { useApi, useFilteredApi } from "@/lib/api";
import type { DepthClass } from "@/lib/filters";
import {
  formatDate,
  formatDateTime,
  formatDecimal,
  formatEnergy,
  formatInt,
  formatMagnitude,
  formatPercent,
} from "@/lib/format";
import { GRAIN_NOUN, GRAIN_OPTIONS, autoGrain, periodRange } from "@/lib/grain";
import type { ActivityRow, CalendarCell, Grain, Meta, Overview } from "@/lib/types";

export default function OverviewPage() {
  const { filters, patch, toggleRegion } = useFilters();
  const meta = useApi<Meta>("meta");
  const catalogStart = meta.data?.summary?.firstEvent?.slice(0, 10);

  const [grainChoice, setGrainChoice] = useState<Grain | "auto">("auto");
  const grain = grainChoice === "auto" ? autoGrain(filters, catalogStart) : grainChoice;

  const overview = useFilteredApi<Overview>("overview");
  const activity = useFilteredApi<ActivityRow[]>("activity", { grain });
  const calendar = useFilteredApi<CalendarCell[]>("calendar");

  const k = overview.data?.kpis;
  const empty = k?.events === 0;
  const spark = activity.data?.slice(-24).map((r) => r.events);
  const spark6 = activity.data?.slice(-24).map((r) => r.m6Plus);

  // Clique num período: filtra por ele e a granularidade automática desce um nível.
  const drill = (period: string) => {
    patch(periodRange(period, grain));
    setGrainChoice("auto");
  };

  const toggleDepth = (d: DepthClass) => {
    const set = new Set(filters.depth ?? []);
    if (set.has(d)) set.delete(d);
    else set.add(d);
    patch({ depth: [...set] });
  };

  return (
    <div className="mx-auto max-w-[1600px] space-y-4">
      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6" aria-label="Indicadores">
        <KpiCard
          label="Eventos"
          value={formatInt(k?.events)}
          current={k?.events}
          previous={k?.prevEvents}
          hint={k ? "no período filtrado" : undefined}
          spark={spark}
          loading={overview.isLoading}
        />
        <KpiCard
          label="Eventos M6+"
          value={formatInt(k?.m6Plus)}
          current={k?.m6Plus}
          previous={k?.prevM6Plus}
          hint={k ? `${formatInt(k.m7Plus)} acima de M7` : undefined}
          spark={spark6}
          loading={overview.isLoading}
        />
        <KpiCard
          label="Maior magnitude"
          value={formatMagnitude(k?.maxMagnitude)}
          hint={k?.maxPlace ? `${k.maxPlace} · ${formatDate(k.maxTime)}` : undefined}
          loading={overview.isLoading}
        />
        <KpiCard
          label="Energia liberada"
          value={formatEnergy(k?.energyJoules)}
          hint="equivalente em TNT"
          loading={overview.isLoading}
        />
        <KpiCard
          label="Profundidade mediana"
          value={k?.medianDepthKm != null ? `${formatDecimal(k.medianDepthKm, 0)} km` : "–"}
          hint="metade dos eventos acima disso"
          loading={overview.isLoading}
        />
        <KpiCard
          label="Choques principais"
          value={formatPercent(k?.mainshockPct, 0)}
          hint="o restante são réplicas e precursores"
          loading={overview.isLoading}
        />
      </section>

      <Panel
        title="Atividade sísmica"
        subtitle={`Eventos por ${GRAIN_NOUN[grain]}, por faixa de magnitude. Clique numa barra para detalhar.`}
        loading={activity.isLoading}
        refreshing={activity.isPlaceholderData}
        error={activity.error}
        empty={empty}
        actions={
          <Segmented
            label="Granularidade"
            value={grainChoice}
            onChange={setGrainChoice}
            options={[{ value: "auto", label: "Auto" }, ...GRAIN_OPTIONS]}
          />
        }
        table={activity.data && <ActivityTable rows={activity.data} grain={grain} />}
      >
        {activity.data && <ActivityChart rows={activity.data} grain={grain} onSelectPeriod={drill} />}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-5">
        <Panel
          className="lg:col-span-3"
          title="Regiões mais ativas"
          subtitle="Clique numa barra para filtrar a região"
          loading={overview.isLoading}
          refreshing={overview.isPlaceholderData}
          error={overview.error}
          empty={empty}
          table={overview.data && <RegionTable rows={overview.data.regions} />}
        >
          {overview.data && (
            <RegionBars rows={overview.data.regions} selected={filters.regions ?? []} onToggle={toggleRegion} />
          )}
        </Panel>

        <div className="flex flex-col gap-4 lg:col-span-2">
          <Panel
            title="Profundidade do foco"
            subtitle="Clique numa faixa para filtrar"
            loading={overview.isLoading}
            refreshing={overview.isPlaceholderData}
            error={overview.error}
            empty={empty}
            expandable={false}
          >
            {overview.data && (
              <DepthSplit rows={overview.data.depth} selected={filters.depth ?? []} onToggle={toggleDepth} />
            )}
          </Panel>

          <Panel
            title="Maiores eventos"
            loading={overview.isLoading}
            refreshing={overview.isPlaceholderData}
            error={overview.error}
            empty={empty}
            expandable={false}
          >
            <ul className="divide-y divide-[var(--border)]">
              {overview.data?.strongest.map((e) => (
                <li key={e.eventId}>
                  <a
                    href={usgsEventUrl(e.eventId)}
                    target="_blank"
                    rel="noreferrer"
                    className="group flex items-center gap-3 py-2 text-sm"
                  >
                    <Magnitude value={e.magnitude} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-fg">{e.place || e.region}</span>
                      <span className="block text-xs text-muted">{formatDateTime(e.eventTime)}</span>
                    </span>
                    <ExternalLink size={13} className="text-muted opacity-0 group-hover:opacity-100" aria-hidden />
                  </a>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>

      <Panel
        title="Calendário de atividade"
        subtitle="Eventos por mês. Clique numa célula para ver só aquele mês."
        loading={calendar.isLoading}
        refreshing={calendar.isPlaceholderData}
        error={calendar.error}
        empty={empty}
      >
        {calendar.data && (
          <CalendarHeatmap
            cells={calendar.data}
            onSelectMonth={(year, month) => {
              patch(periodRange(`${year}-${String(month).padStart(2, "0")}-01`, "month"));
              setGrainChoice("auto");
            }}
          />
        )}
      </Panel>
    </div>
  );
}
