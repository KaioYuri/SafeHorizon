import type { DensityCell, QuakePoint } from "@/lib/types";
import { readEnum, readFilters, readInt, route } from "@/server/http";
import { densityGrid, mapEvents } from "@/server/queries";

export const dynamic = "force-dynamic";

export const GET = route<{ points?: QuakePoint[]; cells?: DensityCell[] }>(async (req) => {
  const filters = readFilters(req);
  const mode = readEnum(req, "mode", ["points", "density"] as const, "points");
  if (mode === "density") {
    const cell = readEnum(req, "cell", ["1", "2", "5"] as const, "2");
    return { cells: await densityGrid(filters, Number(cell)) };
  }
  return { points: await mapEvents(filters, readInt(req, "limit", 3000, 100, 10000)) };
});
