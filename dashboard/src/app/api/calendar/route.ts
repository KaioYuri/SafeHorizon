import type { CalendarCell } from "@/lib/types";
import { readFilters, route } from "@/server/http";
import { calendar } from "@/server/queries";

export const dynamic = "force-dynamic";

export const GET = route<CalendarCell[]>((req) => calendar(readFilters(req)));
