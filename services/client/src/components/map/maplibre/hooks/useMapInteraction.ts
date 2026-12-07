"use client";

import { useEffect } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import { INTERACTIVE_LAYER_IDS } from "../constants";

/**
 * The pointer cursor over anything a tap opens (pins, clusters, the
 * selected pin).
 *
 * @param mapRef  - ref to the react-map-gl Map
 * @param enabled - pass a flag (e.g. `mapReady`) so the effect re-runs once
 *                  the map is actually ready
 */
export function useMapInteraction(
  mapRef: React.RefObject<MapRef | null>,
  enabled: boolean,
) {
  useEffect(() => {
    if (!enabled) return;
    const map = mapRef.current?.getMap();
    if (!map) return;

    const handleMouseEnter = () => {
      map.getCanvas().style.cursor = "pointer";
    };
    const handleMouseLeave = () => {
      map.getCanvas().style.cursor = "";
    };

    for (const layer of INTERACTIVE_LAYER_IDS) {
      map.on("mouseenter", layer, handleMouseEnter);
      map.on("mouseleave", layer, handleMouseLeave);
    }
    return () => {
      for (const layer of INTERACTIVE_LAYER_IDS) {
        map.off("mouseenter", layer, handleMouseEnter);
        map.off("mouseleave", layer, handleMouseLeave);
      }
    };
  }, [mapRef, enabled]);
}
