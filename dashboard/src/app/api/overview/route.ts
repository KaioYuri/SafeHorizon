import type { Overview } from "@/lib/types";
import { readFilters, route } from "@/server/http";
import { depthClasses, kpis, mapEvents, topRegions } from "@/server/queries";

export const dynamic = "force-dynamic";

export const GET = route<Overview>(async (req) => {
  const filters = readFilters(req);
  const [k, depth, regions, strongest] = await Promise.all([
    kpis(filters),
    depthClasses(filters),
    topRegions(filters, 15),
    mapEvents(filters, 8),
  ]);
  return { kpis: k, depth, regions, strongest };
});
