"use client";

import * as Slider from "@radix-ui/react-slider";
import * as Switch from "@radix-ui/react-switch";
import clsx from "clsx";
import { Check, Search, X } from "lucide-react";
import { useMemo, useState } from "react";

import { useFilters } from "@/hooks/use-filters";
import { useApi } from "@/lib/api";
import { DEPTH_CLASSES, MAG_MAX, MAG_MIN, hasActiveFilters, type DepthClass } from "@/lib/filters";
import { DEPTH_LABELS, formatCompact, formatDecimal, formatInt } from "@/lib/format";
import type { Meta } from "@/lib/types";

const DEPTH_COLOR: Record<DepthClass, string> = {
  shallow: "var(--series-1)",
  intermediate: "var(--series-2)",
  deep: "var(--series-3)",
};

function isoDaysAgo(days: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

const today = () => new Date().toISOString().slice(0, 10);

const PRESETS = [
  { label: "30 dias", from: () => isoDaysAgo(30) },
  { label: "12 meses", from: () => isoDaysAgo(365) },
  { label: "5 anos", from: () => isoDaysAgo(5 * 365) },
  { label: "10 anos", from: () => isoDaysAgo(10 * 365) },
  { label: "Desde 2000", from: () => "2000-01-01" },
] as const;

export function FilterPane({ onClose }: { onClose?: () => void }) {
  const { filters, patch, clear, toggleRegion } = useFilters();
  const meta = useApi<Meta>("meta");
  const firstDay = meta.data?.summary?.firstEvent?.slice(0, 10) ?? "1974-01-01";

  return (
    <aside aria-label="Filtros" className="flex h-full w-full flex-col bg-surface">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold">Filtros</h2>
        <div className="flex items-center gap-2">
          {hasActiveFilters(filters) && (
            <button type="button" onClick={clear} className="text-xs font-medium text-fg-2 underline-offset-2 hover:text-fg hover:underline">
              Limpar tudo
            </button>
          )}
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Fechar filtros" className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg">
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      <div className="scroll-thin flex-1 space-y-6 overflow-y-auto px-4 py-4">
        <Section title="Período" hint="UTC">
          <div className="flex flex-wrap gap-1.5">
            <Chip active={!filters.from && !filters.to} onClick={() => patch({ from: undefined, to: undefined })}>
              Tudo
            </Chip>
            {PRESETS.map((p) => {
              const from = p.from();
              return (
                <Chip key={p.label} active={filters.from === from && filters.to === today()} onClick={() => patch({ from, to: today() })}>
                  {p.label}
                </Chip>
              );
            })}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <DateInput label="De" value={filters.from} min={firstDay} max={filters.to ?? today()} onChange={(from) => patch({ from })} />
            <DateInput label="Até" value={filters.to} min={filters.from ?? firstDay} max={today()} onChange={(to) => patch({ to })} />
          </div>
        </Section>

        <Section title="Magnitude">
          <MagnitudeRange
            min={filters.minMag}
            max={filters.maxMag}
            onCommit={(min, max) =>
              patch({ minMag: min <= MAG_MIN ? undefined : min, maxMag: max >= MAG_MAX ? undefined : max })
            }
          />
        </Section>

        <Section title="Profundidade">
          <div className="space-y-1">
            {DEPTH_CLASSES.map((d) => {
              const selected = filters.depth?.includes(d) ?? false;
              return (
                <CheckRow
                  key={d}
                  checked={selected}
                  onChange={() => {
                    const set = new Set(filters.depth ?? []);
                    if (selected) set.delete(d);
                    else set.add(d);
                    patch({ depth: [...set] });
                  }}
                  swatch={DEPTH_COLOR[d]}
                >
                  {DEPTH_LABELS[d]}
                </CheckRow>
              );
            })}
          </div>
        </Section>

        <Section title="Regiões" hint={filters.regions?.length ? `${filters.regions.length} selecionada(s)` : undefined}>
          <RegionPicker
            regions={meta.data?.regions ?? []}
            loading={meta.isLoading}
            selected={filters.regions ?? []}
            onToggle={toggleRegion}
          />
        </Section>

        <Section title="Opções">
          <div className="space-y-3">
            <Toggle
              checked={!!filters.mainshocksOnly}
              onChange={(v) => patch({ mainshocksOnly: v || undefined })}
              label="Só choques principais"
              description="Remove réplicas e precursores (declustering de Gardner–Knopoff)."
            />
            <Toggle
              checked={!!filters.reviewedOnly}
              onChange={(v) => patch({ reviewedOnly: v || undefined })}
              label="Só eventos revisados"
              description="Ignora localizações automáticas ainda não revisadas por um sismólogo."
            />
          </div>
        </Section>
      </div>
    </aside>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-2">{title}</h3>
        {hint && <span className="text-[11px] text-muted">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={clsx(
        "rounded-full border px-2.5 py-1 text-xs transition-colors",
        active ? "border-transparent bg-ink text-on-ink" : "border-line text-fg-2 hover:border-[var(--axis)] hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}

function DateInput({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value?: string;
  min?: string;
  max?: string;
  onChange: (value: string | undefined) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-[11px] text-muted">
      {label}
      <input
        type="date"
        value={value ?? ""}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value || undefined)}
        className="tnum rounded-md border border-line bg-surface px-2 py-1.5 text-xs text-fg focus:outline-2 focus:outline-[var(--series-1)]"
      />
    </label>
  );
}

function MagnitudeRange({ min, max, onCommit }: { min?: number; max?: number; onCommit: (min: number, max: number) => void }) {
  // Enquanto arrasta, mostra o rascunho; ao soltar, o valor volta a vir da URL.
  const [draft, setDraft] = useState<[number, number] | null>(null);
  const value = draft ?? [min ?? MAG_MIN, max ?? MAG_MAX];

  return (
    <div>
      <div className="mb-3 flex justify-between text-sm font-medium tnum">
        <span>M{formatDecimal(value[0])}</span>
        <span>M{formatDecimal(value[1])}{value[1] >= MAG_MAX ? "+" : ""}</span>
      </div>
      <Slider.Root
        className="relative flex h-5 touch-none select-none items-center"
        min={MAG_MIN}
        max={MAG_MAX}
        step={0.1}
        minStepsBetweenThumbs={1}
        value={value}
        onValueChange={(v) => setDraft([v[0]!, v[1]!])}
        onValueCommit={(v) => {
          setDraft(null);
          onCommit(v[0]!, v[1]!);
        }}
      >
        <Slider.Track className="relative h-1 grow rounded-full bg-surface-2">
          <Slider.Range className="absolute h-full rounded-full bg-ink" />
        </Slider.Track>
        {["Magnitude mínima", "Magnitude máxima"].map((label) => (
          <Slider.Thumb
            key={label}
            aria-label={label}
            className="block size-4 rounded-full border-2 border-ink bg-surface shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--series-1)]"
          />
        ))}
      </Slider.Root>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {[5, 6, 7].map((m) => (
          <Chip key={m} active={min === m && max === undefined} onClick={() => onCommit(m, MAG_MAX)}>
            M{m}+
          </Chip>
        ))}
      </div>
    </div>
  );
}

function CheckRow({
  checked,
  onChange,
  swatch,
  children,
  aside,
}: {
  checked: boolean;
  onChange: () => void;
  swatch?: string;
  children: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={onChange}
      className="flex w-full items-center gap-2.5 rounded-md px-1.5 py-1.5 text-left text-sm hover:bg-surface-2"
    >
      <span
        className={clsx(
          "grid size-4 shrink-0 place-items-center rounded border",
          checked ? "border-ink bg-ink text-on-ink" : "border-[var(--axis)]",
        )}
      >
        {checked && <Check size={12} strokeWidth={3} />}
      </span>
      {swatch && <span className="size-2.5 shrink-0 rounded-sm" style={{ background: swatch }} />}
      <span className="min-w-0 flex-1 truncate text-fg">{children}</span>
      {aside}
    </button>
  );
}

function RegionPicker({
  regions,
  loading,
  selected,
  onToggle,
}: {
  regions: Meta["regions"];
  loading: boolean;
  selected: number[];
  onToggle: (id: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const chosen = new Set(selected);
    const matches = regions.filter((r) => !q || r.name.toLowerCase().includes(q));
    // Selecionadas sempre no topo, depois por atividade.
    const ordered = [...matches.filter((r) => chosen.has(r.regionId)), ...matches.filter((r) => !chosen.has(r.regionId))];
    return showAll || q ? ordered : ordered.slice(0, Math.max(12, chosen.size));
  }, [regions, query, selected, showAll]);

  if (loading) return <div className="h-40 animate-pulse rounded-md bg-surface-2" />;

  return (
    <div>
      <label className="relative mb-2 block">
        <Search size={14} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Buscar entre ${regions.length} regiões`}
          aria-label="Buscar região"
          className="w-full rounded-md border border-line bg-surface py-1.5 pl-7 pr-2 text-xs focus:outline-2 focus:outline-[var(--series-1)]"
        />
      </label>
      <div className="space-y-0.5">
        {visible.map((r) => (
          <CheckRow
            key={r.regionId}
            checked={selected.includes(r.regionId)}
            onChange={() => onToggle(r.regionId)}
            aside={
              <span className="tnum text-[11px] text-muted" title={`${formatInt(r.events)} eventos`}>
                {formatCompact(r.events)}
              </span>
            }
          >
            {r.name}
          </CheckRow>
        ))}
        {visible.length === 0 && <p className="px-1.5 py-2 text-xs text-muted">Nenhuma região encontrada.</p>}
      </div>
      {!query && regions.length > visible.length && (
        <button type="button" onClick={() => setShowAll(true)} className="mt-1 px-1.5 text-xs font-medium text-fg-2 hover:text-fg">
          Mostrar todas ({regions.length})
        </button>
      )}
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  description: string;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3">
      <span>
        <span className="block text-sm text-fg">{label}</span>
        <span className="block text-[11px] leading-snug text-muted">{description}</span>
      </span>
      <Switch.Root
        checked={checked}
        onCheckedChange={onChange}
        className="relative mt-0.5 h-5 w-9 shrink-0 rounded-full bg-[var(--axis)] transition-colors data-[state=checked]:bg-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--series-1)]"
      >
        <Switch.Thumb className="block size-4 translate-x-0.5 rounded-full bg-surface shadow transition-transform data-[state=checked]:translate-x-[18px]" />
      </Switch.Root>
    </label>
  );
}
