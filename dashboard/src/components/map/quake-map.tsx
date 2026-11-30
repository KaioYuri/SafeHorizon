"use client";

import maplibregl, { type GeoJSONSource, type Map as MapLibreMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";

import { useChartColors } from "@/components/charts/theme";
import { useTheme } from "@/components/providers";
import { usgsEventUrl } from "@/components/ui/magnitude";
import { DEPTH_SHORT, formatDateTime, formatDecimal, formatInt } from "@/lib/format";
import type { DensityCell, QuakePoint } from "@/lib/types";

const STYLES = {
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
};

type Mode = "points" | "density";

interface Props {
  mode: Mode;
  points: QuakePoint[];
  cells: DensityCell[];
}

function depthClass(depth: number | null) {
  if (depth === null) return "unknown";
  return depth < 70 ? "shallow" : depth < 300 ? "intermediate" : "deep";
}

function toGeoJSON(mode: Mode, points: QuakePoint[], cells: DensityCell[]): GeoJSON.FeatureCollection {
  if (mode === "density") {
    return {
      type: "FeatureCollection",
      features: cells.map((c) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [c.longitude, c.latitude] },
        properties: { events: c.events, weight: Math.log10(c.events + 1), maxMagnitude: c.maxMagnitude },
      })),
    };
  }
  return {
    type: "FeatureCollection",
    features: points.map((p) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.longitude, p.latitude] },
      properties: { ...p, depthClass: depthClass(p.depthKm) },
    })),
  };
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

export default function QuakeMap({ mode, points, cells }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const { theme } = useTheme();
  const colors = useChartColors();
  const latest = useRef({ mode, points, cells, colors });
  useEffect(() => {
    latest.current = { mode, points, cells, colors };
  });

  // Recria fontes e camadas sempre que o estilo base (claro/escuro) carrega.
  const installLayers = useRef(() => {
    const m = map.current;
    if (!m) return;
    const { mode: md, points: pts, cells: cl, colors: c } = latest.current;
    for (const id of ["quake-points", "quake-heat"]) if (m.getLayer(id)) m.removeLayer(id);
    if (m.getSource("quakes")) m.removeSource("quakes");
    m.addSource("quakes", { type: "geojson", data: toGeoJSON(md, pts, cl) });

    if (md === "density") {
      m.addLayer({
        id: "quake-heat",
        type: "heatmap",
        source: "quakes",
        paint: {
          "heatmap-weight": ["interpolate", ["linear"], ["get", "weight"], 0, 0, 3, 1],
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 0, 0.8, 5, 2],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 0, 8, 4, 22, 7, 40],
          "heatmap-opacity": 0.85,
          "heatmap-color": [
            "interpolate", ["linear"], ["heatmap-density"],
            0, "rgba(0,0,0,0)",
            0.15, c.seq[0],
            1, c.seq[1],
          ],
        },
      });
      return;
    }

    m.addLayer({
      id: "quake-points",
      type: "circle",
      source: "quakes",
      layout: { "circle-sort-key": ["get", "magnitude"] },
      paint: {
        "circle-radius": [
          "interpolate", ["exponential", 1.6], ["get", "magnitude"],
          4.5, 2.5, 6, 5, 7, 9, 8, 15, 9.5, 26,
        ],
        "circle-color": [
          "match", ["get", "depthClass"],
          "shallow", c.series[0],
          "intermediate", c.series[1],
          "deep", c.series[2],
          c.muted,
        ],
        "circle-opacity": 0.82,
        "circle-stroke-color": c.surface,
        "circle-stroke-width": 1,
      },
    });
  });

  useEffect(() => {
    if (!container.current) return;
    const m = new maplibregl.Map({
      container: container.current,
      style: STYLES[document.documentElement.dataset.theme === "dark" ? "dark" : "light"],
      center: [160, 5],
      zoom: 1.2,
      minZoom: 0.6,
      attributionControl: { compact: true },
      dragRotate: false,
    });
    map.current = m;
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    m.on("style.load", () => installLayers.current());

    m.on("click", "quake-points", (e) => {
      const f = e.features?.[0];
      if (!f) return;
      const p = f.properties as unknown as QuakePoint & { depthClass: string };
      const coords = (f.geometry as GeoJSON.Point).coordinates as [number, number];
      new maplibregl.Popup({ offset: 10, maxWidth: "280px" })
        .setLngLat(coords)
        .setHTML(
          `<div style="font-size:13px;line-height:1.45">
            <div style="font-size:18px;font-weight:600">M${formatDecimal(Number(p.magnitude))}</div>
            <div style="font-weight:500">${escapeHtml(String(p.place || p.region))}</div>
            <div style="color:var(--text-2);margin-top:4px">${formatDateTime(p.eventTime)}</div>
            <div style="color:var(--text-2)">${p.depthKm === null || p.depthKm === undefined ? "–" : formatDecimal(Number(p.depthKm), 0)} km · ${DEPTH_SHORT[p.depthClass] ?? "–"}${String(p.isMainshock) === "false" ? " · réplica" : ""}</div>
            <a href="${usgsEventUrl(p.eventId)}" target="_blank" rel="noreferrer" style="display:inline-block;margin-top:8px;color:var(--series-1);font-weight:500">Ver na USGS ↗</a>
          </div>`,
        )
        .addTo(m);
    });
    m.on("mouseenter", "quake-points", () => (m.getCanvas().style.cursor = "pointer"));
    m.on("mouseleave", "quake-points", () => (m.getCanvas().style.cursor = ""));

    const hover = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 8 });
    m.on("mousemove", "quake-heat", (e) => {
      const f = m.queryRenderedFeatures(e.point, { layers: ["quake-heat"] })[0];
      if (!f) return hover.remove();
      hover
        .setLngLat(e.lngLat)
        .setHTML(`<b>${formatInt(Number(f.properties.events))}</b> eventos na célula<br/>maior: M${formatDecimal(Number(f.properties.maxMagnitude))}`)
        .addTo(m);
    });
    m.on("mouseleave", "quake-heat", () => hover.remove());

    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  // Troca de tema: novo estilo base; as camadas voltam no style.load.
  useEffect(() => {
    map.current?.setStyle(STYLES[theme]);
  }, [theme]);

  // Novos dados ou modo: atualiza a fonte sem recriar o mapa.
  useEffect(() => {
    const m = map.current;
    if (!m || !m.isStyleLoaded()) return;
    const source = m.getSource("quakes") as GeoJSONSource | undefined;
    const needsRebuild = (mode === "density") !== !!m.getLayer("quake-heat");
    if (!source || needsRebuild) installLayers.current();
    else source.setData(toGeoJSON(mode, points, cells));
  }, [mode, points, cells, colors]);

  return <div ref={container} className="h-full w-full" />;
}
