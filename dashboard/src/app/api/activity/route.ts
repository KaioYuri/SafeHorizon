import type { ActivityRow, Grain } from "@/lib/types";
import { readEnum, readFilters, route } from "@/server/http";
import { activity } from "@/server/queries";

export const dynamic = "force-dynamic";

const GRAINS: readonly Grain[] = ["day", "week", "month", "quarter", "year"];

export const GET = route<ActivityRow[]>((req) =>
  activity(readFilters(req), readEnum(req, "grain", GRAINS, "month")),
);
