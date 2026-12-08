"use client";

import { useEffect, useRef } from "react";
import { notify } from "@/components/app/notify";
import { useNavigate } from "@/components/app/useNavigate";

/** The toast a deleted or hidden place's link lands on the map with. */
export const PLACE_GONE_TOAST = "That place isn’t on the map anymore";

/**
 * `/places/[id]` for a place that is gone, or never was yours to see
 * (Places-Place `gone`, PLC-55): the map, with one toast saying so, rather
 * than a generic "Can't open this page". The history entry is replaced, so
 * Back does not return to the dead link.
 */
export function PlaceGone() {
  const navigate = useNavigate();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    notify(PLACE_GONE_TOAST);
    navigate.replace("/map");
  }, [navigate]);
  return null;
}
