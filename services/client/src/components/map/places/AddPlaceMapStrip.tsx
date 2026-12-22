"use client";

import { useEffect, useRef, useState } from "react";
import { useResolvedTheme } from "@/lib/theme/client";
import { basemapStyle, MAP_CANVAS_BACKGROUND } from "../maplibre/basemap";
import { MAPLIBRE_WORKER_URL } from "../maplibre/workerUrl";
import { CenterPinOverlay } from "./CenterPinOverlay";

const NO_PADDING = { top: 0, bottom: 0, left: 0, right: 0 };

export type StripPoint = { latitude: number; longitude: number };

/**
 * Map-desktop `add` (DSB-40): the Add a place dialog's own map strip. The pin
 * stands at the strip's centre and the person drags the map under it; each
 * settled drag reports the new centre. Zoom stays put (the dialog is about
 * the spot, not the view), and without WebGL the strip is the canvas colour
 * with the pin, so the place still adds at the map's centre.
 */
export function AddPlaceMapStrip({
  start,
  onMove,
}: {
  /** The big map's centre: the strip stays on it until the person drags. */
  start: StripPoint;
  onMove: (point: StripPoint) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const theme = useResolvedTheme();
  const [ready, setReady] = useState(false);
  const first = useRef(start);
  // VL-3: a first location that comes late moves the big map, and the pin
  // with it; once the person has dragged, the spot is theirs.
  const dragged = useRef(false);
  const jump = useRef<((to: StripPoint) => void) | null>(null);
  const { latitude, longitude } = start;
  useEffect(() => {
    if (dragged.current) return;
    first.current = { latitude, longitude };
    jump.current?.(first.current);
  }, [latitude, longitude]);
  const report = useRef(onMove);
  report.current = onMove;
  useEffect(() => {
    const node = container.current;
    if (node === null) return;
    let live = true;
    let map: { remove: () => void } | null = null;
    void import("maplibre-gl").then((maplibregl) => {
      if (!live) return;
      try {
        maplibregl.setWorkerUrl(MAPLIBRE_WORKER_URL);
        const instance = new maplibregl.Map({
          container: node,
          style: basemapStyle(theme === "dark"),
          center: [first.current.longitude, first.current.latitude],
          zoom: 16,
          attributionControl: false,
          scrollZoom: false,
          boxZoom: false,
          doubleClickZoom: false,
          touchZoomRotate: false,
          dragRotate: false,
          keyboard: false,
        });
        instance.once("load", () => {
          if (live) setReady(true);
        });
        // The dialog opens scaled in: the canvas sized itself mid-animation.
        if (typeof ResizeObserver !== "undefined") {
          const observer = new ResizeObserver(() => instance.resize());
          observer.observe(node);
          instance.once("remove", () => observer.disconnect());
        }
        jump.current = (to) =>
          instance.jumpTo({ center: [to.longitude, to.latitude] });
        instance.on("dragstart", () => {
          dragged.current = true;
        });
        instance.on("moveend", () => {
          if (!dragged.current) return;
          const c = instance.getCenter();
          first.current = { latitude: c.lat, longitude: c.lng };
          report.current(first.current);
        });
        map = instance;
      } catch {
        // maplibre-gl needs WebGL2; without it the canvas colour stays.
      }
    });
    return () => {
      live = false;
      jump.current = null;
      map?.remove();
      setReady(false);
    };
  }, [theme]);
  return (
    <div
      data-slot="add-place-strip"
      data-ready={ready ? "true" : "false"}
      style={{ background: MAP_CANVAS_BACKGROUND }}
      className="relative h-40 shrink-0 overflow-hidden"
    >
      {/* MapLibre sets `position: relative` on its container, which undoes
          `absolute inset-0` and leaves it 0 tall: it fills the strip by size
          instead (as PlaceHero's snippet does). */}
      <div ref={container} aria-hidden className="size-full" />
      <CenterPinOverlay padding={NO_PADDING} />
      <p className="t-cap pointer-events-none absolute inset-x-0 bottom-2 m-0 text-center">
        <span className="rounded-full bg-surface-1/90 px-2.5 py-1 text-ink">
          Drag the map to move the pin
        </span>
      </p>
    </div>
  );
}
