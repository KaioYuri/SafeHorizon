"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";

import { parseFilters, serializeFilters, type Filters } from "@/lib/filters";

/**
 * Os filtros vivem na URL: qualquer combinação pode ser compartilhada por link
 * e o botão voltar do navegador desfaz a última mudança.
 */
export function useFilters() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const queryString = searchParams.toString();
  const filters = useMemo(() => parseFilters(new URLSearchParams(queryString)), [queryString]);

  const setFilters = useCallback(
    (next: Filters | ((current: Filters) => Filters)) => {
      const value = typeof next === "function" ? next(filters) : next;
      const qs = serializeFilters(value).toString();
      router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [filters, pathname, router],
  );

  const patch = useCallback(
    (changes: Partial<Filters>) => setFilters((current) => ({ ...current, ...changes })),
    [setFilters],
  );

  const toggleRegion = useCallback(
    (regionId: number) =>
      setFilters((current) => {
        const set = new Set(current.regions ?? []);
        if (set.has(regionId)) set.delete(regionId);
        else set.add(regionId);
        return { ...current, regions: [...set] };
      }),
    [setFilters],
  );

  return {
    filters,
    queryString: serializeFilters(filters).toString(),
    setFilters,
    patch,
    toggleRegion,
    clear: () => setFilters({}),
  };
}
