"use client";

import clsx from "clsx";
import { AlertTriangle, Maximize2, Minimize2, Table2, BarChart3 } from "lucide-react";
import { useEffect, useState } from "react";

interface PanelProps {
  title: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
  /** Conteúdo alternativo em tabela: todo gráfico tem uma leitura sem cor nem hover. */
  table?: React.ReactNode;
  loading?: boolean;
  /** Recarregando com dados antigos na tela: esmaece em vez de piscar um skeleton. */
  refreshing?: boolean;
  error?: Error | null;
  empty?: boolean;
  expandable?: boolean;
}

export function Panel({
  title,
  subtitle,
  actions,
  className,
  children,
  table,
  loading,
  refreshing,
  error,
  empty,
  expandable = true,
}: PanelProps) {
  const [showTable, setShowTable] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setExpanded(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  let body: React.ReactNode;
  if (error) body = <PanelMessage icon tone="error">{error.message}</PanelMessage>;
  else if (loading) body = <Skeleton />;
  else if (empty) body = <PanelMessage>Nenhum evento com os filtros atuais.</PanelMessage>;
  else body = showTable && table ? <div className="scroll-thin max-h-[420px] overflow-auto">{table}</div> : children;

  return (
    <>
      {expanded && <div className="fixed inset-0 z-40 bg-black/40" onClick={() => setExpanded(false)} />}
      <section
        className={clsx(
          "flex min-w-0 flex-col rounded-xl border border-line bg-surface",
          expanded ? "fixed inset-4 z-50 overflow-auto p-5 shadow-2xl md:inset-10" : "p-4",
          !expanded && className,
        )}
        aria-busy={loading || refreshing}
      >
        <header className="mb-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="min-w-[min(100%,14rem)] flex-1">
            <h2 className="text-sm font-semibold text-fg">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
          </div>
          <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1">
            {actions}
            {table && (
              <IconButton
                label={showTable ? "Ver gráfico" : "Ver tabela"}
                onClick={() => setShowTable((v) => !v)}
                pressed={showTable}
              >
                {showTable ? <BarChart3 size={15} /> : <Table2 size={15} />}
              </IconButton>
            )}
            {expandable && (
              <IconButton label={expanded ? "Fechar (Esc)" : "Modo foco"} onClick={() => setExpanded((v) => !v)}>
                {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </IconButton>
            )}
          </div>
        </header>
        <div className={clsx("relative min-h-0 flex-1 transition-opacity", refreshing && "opacity-50")}>{body}</div>
      </section>
    </>
  );
}

export function IconButton({
  label,
  onClick,
  pressed,
  children,
}: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      className={clsx(
        "grid size-7 place-items-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--series-1)]",
        pressed && "bg-surface-2 text-fg",
      )}
    >
      {children}
    </button>
  );
}

export function PanelMessage({
  children,
  tone = "muted",
  icon,
}: {
  children: React.ReactNode;
  tone?: "muted" | "error";
  icon?: boolean;
}) {
  return (
    <div
      className={clsx(
        "flex min-h-40 items-center justify-center gap-2 px-4 text-center text-sm",
        tone === "error" ? "text-critical" : "text-muted",
      )}
      role={tone === "error" ? "alert" : undefined}
    >
      {icon && <AlertTriangle size={16} aria-hidden />}
      {children}
    </div>
  );
}

export function Skeleton({ className = "h-64" }: { className?: string }) {
  return <div className={clsx("animate-pulse rounded-lg bg-surface-2", className)} />;
}
