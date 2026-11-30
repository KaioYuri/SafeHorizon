"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useFilters } from "@/hooks/use-filters";

import { NAV } from "./nav";

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="8" fill="var(--ink)" />
        <path
          d="M4 18h5l2.5-7 4 13 3.5-10 2 4H28"
          fill="none"
          stroke="var(--brand)"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {!compact && <span className="text-[15px] font-semibold tracking-tight">SafeHorizon</span>}
    </span>
  );
}

/** Links de navegação levam os filtros junto, como as páginas de um relatório. */
function useNavHref() {
  const { queryString } = useFilters();
  return (href: string, filtered: boolean) => (filtered && queryString ? `${href}?${queryString}` : href);
}

export function Sidebar() {
  const pathname = usePathname();
  const navHref = useNavHref();

  return (
    <nav aria-label="Páginas" className="hidden w-56 shrink-0 flex-col border-r border-line bg-surface px-3 py-4 md:flex">
      <Link href="/" className="mb-6 px-2">
        <Logo />
      </Link>
      <ul className="flex flex-col gap-0.5">
        {NAV.map(({ href, label, icon: Icon, filtered }) => {
          const active = pathname === href;
          return (
            <li key={href}>
              <Link
                href={navHref(href, filtered)}
                aria-current={active ? "page" : undefined}
                className={clsx(
                  "flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors",
                  active ? "bg-ink font-medium text-on-ink" : "text-fg-2 hover:bg-surface-2 hover:text-fg",
                )}
              >
                <Icon size={17} aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="mt-auto px-2 text-[11px] leading-relaxed text-muted">
        Dados: <a className="underline hover:text-fg" href="https://earthquake.usgs.gov/fdsnws/event/1/" target="_blank" rel="noreferrer">USGS ComCat</a>
        <br />
        Terremotos individuais não são previsíveis; aqui tratamos de taxas e probabilidades.
      </div>
    </nav>
  );
}

export function MobileNav() {
  const pathname = usePathname();
  const navHref = useNavHref();
  return (
    <nav aria-label="Páginas" className="scroll-thin -mx-4 flex gap-1 overflow-x-auto px-4 pb-1 md:hidden">
      {NAV.map(({ href, label, icon: Icon, filtered }) => (
        <Link
          key={href}
          href={navHref(href, filtered)}
          aria-current={pathname === href ? "page" : undefined}
          className={clsx(
            "flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs",
            pathname === href ? "bg-ink font-medium text-on-ink" : "text-fg-2 hover:bg-surface-2",
          )}
        >
          <Icon size={14} aria-hidden />
          {label}
        </Link>
      ))}
    </nav>
  );
}
