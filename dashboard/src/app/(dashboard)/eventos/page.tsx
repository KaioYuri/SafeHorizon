"use client";

import clsx from "clsx";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, ExternalLink } from "lucide-react";
import { useState } from "react";

import { Magnitude, usgsEventUrl } from "@/components/ui/magnitude";
import { Panel } from "@/components/ui/panel";
import { useFilters } from "@/hooks/use-filters";
import { useFilteredApi } from "@/lib/api";
import { DEPTH_SHORT, formatDateTime, formatDecimal, formatInt } from "@/lib/format";
import type { EventsPage } from "@/lib/types";

type Sort = "event_time" | "magnitude" | "depth_km" | "region" | "place";

const PAGE_SIZE = 50;
const EXPORT_LIMIT = 50_000;

const COLUMNS: { key: Sort | null; label: string; align?: "right" }[] = [
  { key: "event_time", label: "Data e hora (UTC)" },
  { key: "magnitude", label: "Mag.", align: "right" },
  { key: null, label: "Tipo" },
  { key: "depth_km", label: "Prof. (km)", align: "right" },
  { key: "region", label: "Região" },
  { key: "place", label: "Local" },
  { key: null, label: "Classe" },
];

export default function EventsPage() {
  const { queryString } = useFilters();
  const [sort, setSort] = useState<Sort>("event_time");
  const [desc, setDesc] = useState(true);
  // A página vale para o filtro em que foi escolhida; filtro novo começa na 1.
  const [paging, setPaging] = useState({ filter: queryString, page: 1 });
  const page = paging.filter === queryString ? paging.page : 1;
  const setPage = (next: (p: number) => number) => setPaging({ filter: queryString, page: next(page) });

  const q = useFilteredApi<EventsPage>("events", { sort, dir: desc ? "desc" : "asc", page, pageSize: PAGE_SIZE });
  const total = q.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const onSort = (key: Sort) => {
    if (key === sort) setDesc((d) => !d);
    else {
      setSort(key);
      setDesc(key !== "region" && key !== "place");
    }
    setPage(() => 1);
  };

  const exportHref = `/api/events/export${queryString ? `?${queryString}` : ""}`;

  return (
    <div className="mx-auto max-w-[1600px]">
      <Panel
        title={q.data ? `${formatInt(total)} eventos` : "Eventos"}
        subtitle="Clique numa linha para abrir a página do evento na USGS"
        loading={q.isLoading}
        refreshing={q.isFetching && !q.isLoading}
        error={q.error}
        empty={q.data?.total === 0}
        expandable={false}
        actions={
          <a
            href={exportHref}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line px-2.5 text-xs font-medium text-fg-2 hover:bg-surface-2 hover:text-fg"
            title={total > EXPORT_LIMIT ? `Exporta os ${formatInt(EXPORT_LIMIT)} eventos mais recentes` : "Exportar todos os eventos filtrados"}
          >
            <Download size={13} aria-hidden /> CSV
          </a>
        }
      >
        <div className="scroll-thin -mx-4 overflow-x-auto px-4">
          <table className="tnum w-full min-w-[860px] text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                {COLUMNS.map((col) => (
                  <th
                    key={col.label}
                    scope="col"
                    aria-sort={col.key === sort ? (desc ? "descending" : "ascending") : undefined}
                    className={clsx("pb-2 pr-3 font-medium", col.align === "right" && "text-right")}
                  >
                    {col.key ? (
                      <button
                        type="button"
                        onClick={() => onSort(col.key!)}
                        className={clsx("inline-flex items-center gap-1 hover:text-fg", col.key === sort && "text-fg")}
                      >
                        {col.label}
                        {col.key === sort && (desc ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
                      </button>
                    ) : (
                      col.label
                    )}
                  </th>
                ))}
                <th className="w-6" aria-label="Link" />
              </tr>
            </thead>
            <tbody>
              {q.data?.rows.map((e) => (
                <tr
                  key={e.eventId}
                  onClick={() => window.open(usgsEventUrl(e.eventId), "_blank", "noopener")}
                  className="group cursor-pointer border-t border-line hover:bg-surface-2"
                >
                  <td className="whitespace-nowrap py-2 pr-3">{formatDateTime(e.eventTime)}</td>
                  <td className="py-2 pr-3 text-right"><Magnitude value={e.magnitude} /></td>
                  <td className="py-2 pr-3 text-xs text-muted">{e.magType ?? "–"}</td>
                  <td className="py-2 pr-3 text-right">{e.depthKm !== null ? formatDecimal(e.depthKm, 0) : "–"}</td>
                  <td className="whitespace-nowrap py-2 pr-3">{e.region}</td>
                  <td className="max-w-[340px] truncate py-2 pr-3 text-fg-2" title={e.place}>{e.place || "–"}</td>
                  <td className="whitespace-nowrap py-2 pr-3 text-xs">
                    <span className="text-fg-2">{e.depthClass ? DEPTH_SHORT[e.depthClass] : "–"}</span>
                    {e.isMainshock === false && <span className="ml-1.5 rounded bg-surface-2 px-1.5 py-0.5 text-[10px] text-muted">réplica</span>}
                    {e.reviewStatus === "automatic" && <span className="ml-1.5 rounded bg-surface-2 px-1.5 py-0.5 text-[10px] text-muted">automático</span>}
                  </td>
                  <td className="py-2 text-muted">
                    <ExternalLink size={13} className="opacity-0 group-hover:opacity-100" aria-hidden />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {q.data && total > 0 && (
          <nav aria-label="Paginação" className="mt-4 flex items-center justify-between text-xs text-muted">
            <span className="tnum">
              {formatInt((page - 1) * PAGE_SIZE + 1)}–{formatInt(Math.min(page * PAGE_SIZE, total))} de {formatInt(total)}
            </span>
            <span className="flex items-center gap-1">
              <PageButton label="Página anterior" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                <ChevronLeft size={15} />
              </PageButton>
              <span className="tnum px-2">
                {formatInt(page)} / {formatInt(pages)}
              </span>
              <PageButton label="Próxima página" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                <ChevronRight size={15} />
              </PageButton>
            </span>
          </nav>
        )}
      </Panel>
    </div>
  );
}

function PageButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-7 place-items-center rounded-md border border-line text-fg-2 hover:bg-surface-2 disabled:opacity-40 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}
