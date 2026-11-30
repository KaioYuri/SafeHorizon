"use client";

import { Check, Link2, Moon, SlidersHorizontal, Sun, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { useTheme } from "@/components/providers";
import { useFilters } from "@/hooks/use-filters";
import { useApi } from "@/lib/api";
import type { Filters } from "@/lib/filters";
import { DEPTH_SHORT, formatDate, formatDecimal, formatInt, formatRelative } from "@/lib/format";
import type { Meta } from "@/lib/types";

import { currentNav } from "./nav";
import { MobileNav } from "./sidebar";

interface HeaderProps {
  filtersOpen: boolean;
  onToggleFilters: () => void;
}

export function Header({ filtersOpen, onToggleFilters }: HeaderProps) {
  const pathname = usePathname();
  const nav = currentNav(pathname);
  const { theme, toggle } = useTheme();
  const meta = useApi<Meta>("meta");
  const { filters } = useFilters();
  const summary = meta.data?.summary;
  const activeCount = describeFilters(filters, meta.data).length;

  return (
    <header className="border-b border-line bg-surface px-4 pb-3 pt-3 md:px-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight">{nav.label}</h1>
          <p className="truncate text-xs text-muted">{nav.description}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {summary && (
            <span
              className="hidden items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs text-fg-2 lg:inline-flex"
              title={`Último evento: ${formatDate(summary.lastEvent)} · views atualizadas ${formatRelative(summary.refreshedAt)}`}
            >
              <span className="size-1.5 rounded-full bg-good" aria-hidden />
              <span className="tnum">{formatInt(summary.events)}</span> eventos · atualizado {formatRelative(summary.refreshedAt)}
            </span>
          )}
          <ShareButton />
          <button
            type="button"
            onClick={toggle}
            aria-label={theme === "dark" ? "Usar tema claro" : "Usar tema escuro"}
            title={theme === "dark" ? "Tema claro" : "Tema escuro"}
            className="grid size-8 place-items-center rounded-lg text-fg-2 hover:bg-surface-2 hover:text-fg"
          >
            {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          {nav.filtered && (
            <button
              type="button"
              onClick={onToggleFilters}
              aria-expanded={filtersOpen}
              className="relative inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-xs font-medium text-fg-2 hover:bg-surface-2 hover:text-fg"
            >
              <SlidersHorizontal size={14} aria-hidden />
              <span className="hidden sm:inline">Filtros</span>
              {activeCount > 0 && (
                <span className="grid size-4 place-items-center rounded-full bg-ink text-[10px] text-on-ink">{activeCount}</span>
              )}
            </button>
          )}
        </div>
      </div>
      <div className="mt-2">
        <MobileNav />
      </div>
      {nav.filtered && <ActiveFilters />}
    </header>
  );
}

function ShareButton() {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(window.location.href);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          window.prompt("Copie o link:", window.location.href);
        }
      }}
      title="Copiar link com os filtros atuais"
      aria-label="Copiar link com os filtros atuais"
      className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs text-fg-2 hover:bg-surface-2 hover:text-fg"
    >
      {copied ? <Check size={15} className="text-good-text" /> : <Link2 size={15} />}
      <span className="hidden sm:inline">{copied ? "Copiado" : "Compartilhar"}</span>
    </button>
  );
}

interface FilterChip {
  key: string;
  label: string;
  remove: Partial<Filters>;
}

function describeFilters(f: Filters, meta?: Meta): FilterChip[] {
  const chips: FilterChip[] = [];
  if (f.from || f.to) {
    const label = f.from && f.to ? `${formatDate(f.from)} – ${formatDate(f.to)}` : f.from ? `Desde ${formatDate(f.from)}` : `Até ${formatDate(f.to)}`;
    chips.push({ key: "period", label, remove: { from: undefined, to: undefined } });
  }
  if (f.minMag !== undefined || f.maxMag !== undefined) {
    const label =
      f.maxMag === undefined
        ? `M${formatDecimal(f.minMag!)}+`
        : `M${formatDecimal(f.minMag ?? 4.5)}–${formatDecimal(f.maxMag)}`;
    chips.push({ key: "mag", label, remove: { minMag: undefined, maxMag: undefined } });
  }
  for (const id of f.regions ?? []) {
    const name = meta?.regions.find((r) => r.regionId === id)?.name ?? `Região ${id}`;
    chips.push({ key: `r${id}`, label: name, remove: { regions: (f.regions ?? []).filter((r) => r !== id) } });
  }
  if (f.depth?.length) {
    chips.push({ key: "depth", label: f.depth.map((d) => DEPTH_SHORT[d]).join(", "), remove: { depth: undefined } });
  }
  if (f.mainshocksOnly) chips.push({ key: "main", label: "Só choques principais", remove: { mainshocksOnly: undefined } });
  if (f.reviewedOnly) chips.push({ key: "rev", label: "Só revisados", remove: { reviewedOnly: undefined } });
  return chips;
}

function ActiveFilters() {
  const { filters, patch, clear } = useFilters();
  const meta = useApi<Meta>("meta");
  const chips = describeFilters(filters, meta.data);
  if (!chips.length) return null;

  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Filtros ativos">
      {chips.map((chip) => (
        <span key={chip.key} className="inline-flex items-center gap-1 rounded-full bg-surface-2 py-0.5 pl-2.5 pr-1 text-xs text-fg">
          {chip.label}
          <button
            type="button"
            onClick={() => patch(chip.remove)}
            aria-label={`Remover filtro ${chip.label}`}
            className="grid size-4 place-items-center rounded-full text-muted hover:bg-[var(--axis)] hover:text-fg"
          >
            <X size={11} />
          </button>
        </span>
      ))}
      {chips.length > 1 && (
        <button type="button" onClick={clear} className="px-1.5 text-xs text-muted hover:text-fg">
          Limpar
        </button>
      )}
    </div>
  );
}
