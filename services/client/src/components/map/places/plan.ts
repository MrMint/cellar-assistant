/**
 * Plan a night out (DSB-25/26, Map-desktop `plan`, L28): the picks become a
 * plan. It draws only what we know: straight distances between stops (RA-3),
 * no walking times and no route API. Directions hands the stops to a maps
 * app as waypoints in pick order, and Save as list writes a new list holding
 * the stops. A plan is not kept anywhere else: it lives as long as the picks
 * (DSB-26).
 */
import { metersBetween } from "../core/map-places";
import { MAX_PICKS } from "../desktop/map-desk";
import type { PlaceResult } from "../types";

/** A stop's coordinate as a maps app reads it: "lat,lng". */
const latLng = (place: PlaceResult): string => {
  const [lng, lat] = place.location.coordinates;
  return `${lat},${lng}`;
};

const pointOf = (place: PlaceResult) => {
  const [longitude, latitude] = place.location.coordinates;
  return { latitude: latitude ?? 0, longitude: longitude ?? 0 };
};

/** The stops a plan keeps: each place once, in pick order, at most ten. */
export function planStops(stops: readonly PlaceResult[]): PlaceResult[] {
  const seen = new Set<string>();
  const kept: PlaceResult[] = [];
  for (const stop of stops) {
    if (seen.has(stop.id)) continue;
    seen.add(stop.id);
    kept.push(stop);
    if (kept.length === MAX_PICKS) break;
  }
  return kept;
}

/** Each leg's straight distance in metres, and the whole. */
export function planLegs(stops: readonly PlaceResult[]): {
  legs: number[];
  total: number;
} {
  const legs: number[] = [];
  for (let i = 1; i < stops.length; i += 1) {
    const from = stops[i - 1];
    const to = stops[i];
    if (from && to) legs.push(metersBetween(pointOf(from), pointOf(to)));
  }
  return { legs, total: legs.reduce((sum, meters) => sum + meters, 0) };
}

/**
 * The maps app's directions through the stops (Google Maps' URL scheme,
 * which Apple Maps and others open too): the first stop, the last, and the
 * rest as waypoints in order. Null with no stops.
 */
export function planDirectionsHref(
  stops: readonly PlaceResult[],
): string | null {
  const kept = planStops(stops);
  const first = kept[0];
  const last = kept[kept.length - 1];
  if (!first || !last) return null;
  const params = new URLSearchParams({
    api: "1",
    origin: latLng(first),
    destination: latLng(last),
  });
  const between = kept.slice(1, -1);
  if (between.length > 0)
    params.set("waypoints", between.map(latLng).join("|"));
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

/** A saved plan's list name: "Night out · Dec 10". */
export function planListName(on: Date = new Date()): string {
  // The viewer's own day, written out by hand: no toLocale* in rendered
  // client modules (hydration-safety.test.ts).
  return `Night out · ${MONTHS[on.getMonth()] ?? ""} ${on.getDate()}`;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/** A saved plan is the owner's alone until they share it. */
export const PLAN_LIST_PRIVACY = "PRIVATE" as const;

type Outcome =
  | { success: true; tierListId?: string }
  | { success: false; error: string };

/** The two writes Save as list makes (`useTierListActions`). */
export type PlanListActions = {
  createList: (
    name: string,
    privacy: typeof PLAN_LIST_PRIVACY,
    listType: "place",
  ) => Promise<Outcome>;
  addItems: (
    listId: string,
    picks: readonly { id: string; entityType: string; band: number }[],
  ) => Promise<{ success: true } | { success: false; error: string }>;
};

export type SavePlanResult =
  | { ok: true; listId: string; name: string }
  | { ok: false; error: string };

/**
 * Save as list: one new private place list, then the stops on it unbanded
 * in pick order. It never writes to a list it did not just create, and with
 * no stops it writes nothing.
 */
export async function savePlanAsList(
  stops: readonly PlaceResult[],
  actions: PlanListActions,
  on: Date = new Date(),
): Promise<SavePlanResult> {
  const kept = planStops(stops);
  if (kept.length === 0) return { ok: false, error: "Pick a place first." };
  const name = planListName(on);
  const created = await actions.createList(name, PLAN_LIST_PRIVACY, "place");
  if (!created.success) return { ok: false, error: created.error };
  const listId = created.tierListId;
  if (!listId) return { ok: false, error: "The list wasn't made." };
  const added = await actions.addItems(
    listId,
    kept.map((stop) => ({ id: stop.id, entityType: "place", band: 0 })),
  );
  if (!added.success) return { ok: false, error: added.error };
  return { ok: true, listId, name };
}
