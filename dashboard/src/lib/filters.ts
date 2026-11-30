import { z } from "zod";

export const DEPTH_CLASSES = ["shallow", "intermediate", "deep"] as const;
export type DepthClass = (typeof DEPTH_CLASSES)[number];

export const MAG_MIN = 4.5;
export const MAG_MAX = 9.5;

/** Mesmo formato que as funções mart.* recebem em jsonb. */
export interface Filters {
  from?: string;
  to?: string;
  minMag?: number;
  maxMag?: number;
  regions?: number[];
  depth?: DepthClass[];
  mainshocksOnly?: boolean;
  reviewedOnly?: boolean;
}

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), "data inválida");

export const filtersSchema = z
  .object({
    from: isoDate.optional(),
    to: isoDate.optional(),
    minMag: z.number().min(-2).max(10).optional(),
    maxMag: z.number().min(-2).max(10).optional(),
    regions: z.array(z.number().int().positive()).max(200).optional(),
    depth: z.array(z.enum(DEPTH_CLASSES)).optional(),
    mainshocksOnly: z.boolean().optional(),
    reviewedOnly: z.boolean().optional(),
  })
  .refine((f) => !f.from || !f.to || f.from <= f.to, { message: "'from' depois de 'to'" })
  .refine((f) => f.minMag === undefined || f.maxMag === undefined || f.minMag <= f.maxMag, {
    message: "magnitude mínima maior que a máxima",
  });

function list(value: string | null): string[] {
  return value ? value.split(",").map((v) => v.trim()).filter(Boolean) : [];
}

/**
 * Lê os filtros da query string. Valores malformados viram `undefined`
 * aqui; a validação estrita fica com o `filtersSchema` no servidor.
 */
export function parseFilters(params: URLSearchParams): Filters {
  const filters: Filters = {};
  const from = params.get("from");
  const to = params.get("to");
  if (from) filters.from = from;
  if (to) filters.to = to;

  const [min, max] = (params.get("mag") ?? "").split("-");
  if (min && Number.isFinite(Number(min))) filters.minMag = Number(min);
  if (max && Number.isFinite(Number(max))) filters.maxMag = Number(max);

  const regions = list(params.get("regions")).map(Number).filter(Number.isInteger);
  if (regions.length) filters.regions = regions;

  const depth = list(params.get("depth")).filter((d): d is DepthClass =>
    (DEPTH_CLASSES as readonly string[]).includes(d),
  );
  if (depth.length) filters.depth = depth;

  if (params.get("main") === "1") filters.mainshocksOnly = true;
  if (params.get("reviewed") === "1") filters.reviewedOnly = true;
  return filters;
}

export function serializeFilters(filters: Filters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.minMag !== undefined || filters.maxMag !== undefined) {
    params.set("mag", `${filters.minMag ?? ""}-${filters.maxMag ?? ""}`);
  }
  if (filters.regions?.length) params.set("regions", [...filters.regions].sort((a, b) => a - b).join(","));
  if (filters.depth?.length) params.set("depth", [...filters.depth].sort().join(","));
  if (filters.mainshocksOnly) params.set("main", "1");
  if (filters.reviewedOnly) params.set("reviewed", "1");
  return params;
}

export function hasActiveFilters(filters: Filters): boolean {
  return serializeFilters(filters).size > 0;
}
