import type { Meta } from "@/lib/types";
import { route } from "@/server/http";
import { catalogSummary, regionOptions } from "@/server/queries";

export const dynamic = "force-dynamic";

export const GET = route<Meta>(async () => {
  const [summary, regions] = await Promise.all([catalogSummary(), regionOptions()]);
  return { summary, regions };
}, 900);
