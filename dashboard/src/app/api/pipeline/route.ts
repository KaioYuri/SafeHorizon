import type { PipelineData } from "@/lib/types";
import { route } from "@/server/http";
import { catalogSummary, loadActivity, pipelineRuns, qualityChecks } from "@/server/queries";

export const dynamic = "force-dynamic";

export const GET = route<PipelineData>(async () => {
  const [summary, quality, runs, loads] = await Promise.all([
    catalogSummary(),
    qualityChecks(),
    pipelineRuns(40),
    loadActivity(30),
  ]);
  return { summary, quality, runs, loads };
}, 60);
