import type { Seismology } from "@/lib/types";
import { readFilters, route } from "@/server/http";
import { bValueSeries, depthProfile, exceedance, gutenbergRichter, magnitudeDistribution } from "@/server/queries";

export const dynamic = "force-dynamic";

export const GET = route<Seismology>(async (req) => {
  const filters = readFilters(req);
  const [fit, distribution, bValues, exceed, depth] = await Promise.all([
    gutenbergRichter(filters),
    magnitudeDistribution(filters),
    bValueSeries(filters),
    exceedance(filters),
    depthProfile(filters),
  ]);
  return { fit, distribution, bValues, exceedance: exceed, depthProfile: depth };
});
