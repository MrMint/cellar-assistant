"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import {
  browserTimeZone,
  setTimeZoneCookie,
  timeZoneCookie,
} from "@/lib/time-zone/client";

/** The pages whose diary the server cuts by the zone (`FinishedDiary`). */
const DIARIES = "/cellars/";

/**
 * Tells the server where the person's day turns (X04, R-352), from the
 * signed-in layout: it writes the `ca-tz` cookie on every visit, since Safari
 * keeps one written by a script for 7 days, and again when the app comes back
 * into view, perhaps in another zone. A diary cut in the wrong one is then
 * drawn again. Home isn't: its row corrects itself without moving
 * (`DrinkTonightHere`). A browser that refuses the cookie is not refreshed.
 */
export function TimeZoneSync() {
  const router = useRouter();
  useEffect(() => {
    const tell = () => {
      const zone = browserTimeZone();
      if (zone === null || document.visibilityState === "hidden") return;
      const told = timeZoneCookie();
      setTimeZoneCookie(zone);
      if (told === zone || timeZoneCookie() !== zone) return;
      if (window.location.pathname.startsWith(DIARIES)) router.refresh();
    };
    tell();
    document.addEventListener("visibilitychange", tell);
    return () => document.removeEventListener("visibilitychange", tell);
  }, [router]);
  return null;
}
