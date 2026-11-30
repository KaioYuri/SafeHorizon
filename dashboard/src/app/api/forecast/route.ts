import type { ForecastData } from "@/lib/types";
import { route } from "@/server/http";
import { forecast } from "@/server/queries";

export const dynamic = "force-dynamic";

export const GET = route<ForecastData>(() => forecast(), 900);
