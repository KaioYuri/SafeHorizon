"use client";

import clsx from "clsx";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";

import { FilterPane } from "./filter-pane";
import { Header } from "./header";
import { currentNav } from "./nav";
import { Sidebar } from "./sidebar";

const WIDE_QUERY = "(min-width: 1280px)";
const WIDE = typeof window === "undefined" ? ({ matches: false } as MediaQueryList) : window.matchMedia(WIDE_QUERY);

function subscribeWide(onChange: () => void) {
  WIDE.addEventListener("change", onChange);
  return () => WIDE.removeEventListener("change", onChange);
}

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const filtered = currentNav(pathname).filtered;
  // Painel aberto por padrão em telas largas e fechado no celular, até o
  // usuário abrir ou fechar por conta própria.
  const wide = useSyncExternalStore(subscribeWide, () => WIDE.matches, () => false);
  const [choice, setChoice] = useState<boolean | null>(null);
  const open = choice ?? wide;
  const setOpen = (next: boolean | ((v: boolean) => boolean)) =>
    setChoice(typeof next === "function" ? next(open) : next);

  const showPane = filtered && open;

  return (
    <div className="flex h-dvh overflow-hidden">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header filtersOpen={showPane} onToggleFilters={() => setOpen((v) => !v)} />
        <div className="flex min-h-0 flex-1">
          <main id="conteudo" className="scroll-thin min-w-0 flex-1 overflow-y-auto px-4 py-4 md:px-6 md:py-5">
            {children}
          </main>
          {showPane && (
            <>
              <div className="fixed inset-0 z-30 bg-black/30 xl:hidden" onClick={() => setOpen(false)} aria-hidden />
              <div
                className={clsx(
                  "fixed inset-y-0 right-0 z-40 w-[min(320px,88vw)] border-l border-line shadow-xl",
                  "xl:static xl:z-auto xl:w-72 xl:shadow-none",
                )}
              >
                <FilterPane onClose={() => setOpen(false)} />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
