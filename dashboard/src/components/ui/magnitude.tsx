import { formatDecimal } from "@/lib/format";

function band(m: number) {
  if (m >= 7) return 4;
  if (m >= 6) return 3;
  if (m >= 5) return 2;
  return 1;
}

/** Magnitude em tinta de texto, com a cor da faixa num marcador ao lado. */
export function Magnitude({ value }: { value: number }) {
  return (
    <span className="tnum inline-flex items-center gap-1.5 font-semibold">
      <span className="size-2 rounded-sm" style={{ background: `var(--mag-${band(value)})` }} aria-hidden />
      {formatDecimal(value)}
    </span>
  );
}

export function usgsEventUrl(eventId: string) {
  return `https://earthquake.usgs.gov/earthquakes/eventpage/${encodeURIComponent(eventId)}`;
}
