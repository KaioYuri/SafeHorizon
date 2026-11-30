"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { useFilters } from "@/hooks/use-filters";

export class ApiError extends Error {}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(body?.error ?? `Erro ${res.status}`);
  }
  return res.json() as Promise<T>;
}

type Extra = Record<string, string | number | boolean | undefined>;

function buildUrl(path: string, base: string, extra?: Extra) {
  const params = new URLSearchParams(base);
  for (const [key, value] of Object.entries(extra ?? {})) {
    if (value !== undefined) params.set(key, String(value));
  }
  const qs = params.toString();
  return `/api/${path}${qs ? `?${qs}` : ""}`;
}

/** Endpoint que não depende dos filtros (metadados, modelo, pipeline). */
export function useApi<T>(path: string, extra?: Extra) {
  const url = buildUrl(path, "", extra);
  return useQuery<T>({
    queryKey: [url],
    queryFn: ({ signal }) => fetchJson<T>(url, signal),
  });
}

/**
 * Endpoint que recebe os filtros da URL. Ao trocar o filtro, o resultado
 * anterior continua na tela (esmaecido) até o novo chegar, sem salto de layout.
 */
export function useFilteredApi<T>(path: string, extra?: Extra) {
  const { queryString } = useFilters();
  const url = buildUrl(path, queryString, extra);
  return useQuery<T>({
    queryKey: [url],
    queryFn: ({ signal }) => fetchJson<T>(url, signal),
    placeholderData: keepPreviousData,
  });
}
