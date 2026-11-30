import type { NextRequest } from "next/server";
import { ZodError } from "zod";

import { readFilters } from "@/server/http";
import { exportEvents } from "@/server/queries";

export const dynamic = "force-dynamic";

const MAX_ROWS = 50_000;

const COLUMNS = [
  ["eventId", "event_id"],
  ["eventTime", "time_utc"],
  ["magnitude", "magnitude"],
  ["magType", "mag_type"],
  ["depthKm", "depth_km"],
  ["latitude", "latitude"],
  ["longitude", "longitude"],
  ["region", "region"],
  ["place", "place"],
  ["depthClass", "depth_class"],
  ["reviewStatus", "review_status"],
  ["isMainshock", "is_mainshock"],
] as const;

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = value instanceof Date ? value.toISOString() : String(value);
  // Evita que planilhas interpretem o campo como fórmula.
  if (/^[=+\-@]/.test(text) && typeof value === "string") text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export async function GET(req: NextRequest) {
  try {
    const rows = await exportEvents(readFilters(req), MAX_ROWS);
    const header = COLUMNS.map(([, name]) => name).join(",");
    const lines = rows.map((row) => COLUMNS.map(([key]) => cell(row[key])).join(","));
    const stamp = new Date().toISOString().slice(0, 10);
    return new Response([header, ...lines].join("\n") + "\n", {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="safehorizon-eventos-${stamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof ZodError) return Response.json({ error: "Filtro inválido" }, { status: 400 });
    console.error("[api] export", error);
    return Response.json({ error: "Falha ao exportar" }, { status: 500 });
  }
}
