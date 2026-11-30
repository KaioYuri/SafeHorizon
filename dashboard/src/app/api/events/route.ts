import type { EventsPage } from "@/lib/types";
import { readEnum, readFilters, readInt, route } from "@/server/http";
import { EVENT_SORTS, eventsPage } from "@/server/queries";

export const dynamic = "force-dynamic";

export const GET = route<EventsPage>((req) => {
  const pageSize = readInt(req, "pageSize", 50, 10, 200);
  const page = readInt(req, "page", 1, 1, 100_000);
  return eventsPage(
    readFilters(req),
    readEnum(req, "sort", EVENT_SORTS, "event_time"),
    readEnum(req, "dir", ["asc", "desc"] as const, "desc") === "desc",
    pageSize,
    (page - 1) * pageSize,
  );
});
