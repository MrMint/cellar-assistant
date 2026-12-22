/**
 * The viewer's own places on the map, wherever the view is (F-33, F-34,
 * F-191): where the map first opens, how many of yours lie beyond the view
 * and past which edge, and the chip a list's `/map?list=` link shows.
 *
 * The points come from a whole-world `mapBrowse` filtered to the lists, so a
 * far-off group may arrive as a cluster: its centre and its count stand in
 * for the places in it.
 */

import type { MapBounds, MapDataItem } from "../types";
import { type FilterKind, kindPasses } from "./map-places";

export type OwnPoint = {
  readonly lng: number;
  readonly lat: number;
  readonly count: number;
  /** The place's id; absent on a cluster's stand-in. */
  readonly id?: string;
  /** Its town (`places.locality`); null or absent when it has none. */
  readonly town?: string | null;
  /** Its kind chip, for the town chips' counts. */
  readonly kind?: FilterKind | "other";
};

export type Edges = {
  readonly left: number;
  readonly right: number;
  readonly up: number;
  readonly down: number;
};

/** The whole world, as `mapBrowse` takes it (Web Mercator's latitudes). */
export const WORLD_BOUNDS: MapBounds = {
  west: -180,
  east: 180,
  south: -85,
  north: 85,
};

export function pointsFrom(items: readonly MapDataItem[]): OwnPoint[] {
  return items.map((item) => {
    if ("is_cluster" in item) {
      const [lng, lat] = item.cluster_center.coordinates;
      return { lng, lat, count: item.cluster_count };
    }
    const [lng, lat] = item.location.coordinates;
    return { lng, lat, count: 1 };
  });
}

const inside = (point: OwnPoint, view: MapBounds): boolean =>
  point.lat <= view.north &&
  point.lat >= view.south &&
  point.lng <= view.east &&
  point.lng >= view.west;

export type Edge = keyof Edges;

/**
 * The edge of `view` a point lies past, or null inside it: the one it is
 * furthest past, measured in half-views from the centre.
 */
export function edgeOf(point: OwnPoint, view: MapBounds): Edge | null {
  if (inside(point, view)) return null;
  const hw = Math.max((view.east - view.west) / 2, Number.EPSILON);
  const hh = Math.max((view.north - view.south) / 2, Number.EPSILON);
  const dx = (point.lng - (view.west + view.east) / 2) / hw;
  const dy = (point.lat - (view.south + view.north) / 2) / hh;
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? "left" : "right";
  return dy > 0 ? "up" : "down";
}

/** How many of yours lie outside `view`, and past which edge. */
export function beyondView(
  points: readonly OwnPoint[],
  view: MapBounds,
): { total: number; edges: Edges; points: OwnPoint[] } {
  const edges = { left: 0, right: 0, up: 0, down: 0 };
  const outside: OwnPoint[] = [];
  for (const point of points) {
    const edge = edgeOf(point, view);
    if (edge === null) continue;
    outside.push(point);
    edges[edge] += point.count;
  }
  return {
    total: edges.left + edges.right + edges.up + edges.down,
    edges,
    points: outside,
  };
}

/** The edge most of them lie past, for the beyond chip's arrow. */
export function mainEdge(edges: Edges): Edge | null {
  const order: Edge[] = ["up", "right", "down", "left"];
  let best: Edge | null = null;
  for (const edge of order) {
    if (edges[edge] > 0 && (best === null || edges[edge] > edges[best])) {
      best = edge;
    }
  }
  return best;
}

/** The chip for places whose town is unknown. */
export const NO_TOWN = "Elsewhere";

/**
 * One town chip (H5-156 / F-144, Map board `places`): a town holding places
 * of yours beyond this view. `fit` when part of the town is in view: it says
 * how many more (`+N`) and fits them all. Otherwise its arrow turns `turn`
 * degrees clockwise from up, toward the town, and the chip moves the map
 * there.
 */
export type TownChip = {
  readonly town: string;
  /** How many of the town's places lie beyond the view. */
  readonly count: number;
  readonly fit: boolean;
  readonly turn: number;
  /** Where a tap takes the map: the whole town when `fit`, else its places beyond. */
  readonly points: readonly OwnPoint[];
  readonly label: string;
  readonly aria: string;
};

/** 1234 → "1,234", the same on the server and in the browser (no toLocale*). */
const grouped = (n: number): string =>
  String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** MAP-16: the chips count your places (or the list's), and say so. */
const countWords = (n: number, ofList: boolean, more = ""): string =>
  ofList
    ? `${grouped(n)} ${more}${n === 1 ? "place" : "places"} on the list`
    : `${grouped(n)} ${more}of your places`;

/**
 * The town chips row: your places beyond `view`, grouped by town, nearest
 * first. Only places that pass the kind chips (`kinds`, none = all) count,
 * and while a search is on, only its hits (`onlyIds`).
 */
export function townChips({
  points,
  view,
  kinds,
  onlyIds,
  ofList = false,
}: {
  points: readonly OwnPoint[];
  view: MapBounds;
  kinds: readonly FilterKind[];
  onlyIds: ReadonlySet<string> | null;
  /** The points are a list's (`/map?list=`), not all of yours. */
  ofList?: boolean;
}): TownChip[] {
  const passes = (point: OwnPoint) =>
    kindPasses(point.kind ?? "other", kinds) &&
    (onlyIds === null || (point.id !== undefined && onlyIds.has(point.id)));
  const here = new Set<string>();
  const all = new Map<string, OwnPoint[]>();
  const by = new Map<string, { n: number; x: number; y: number }>();
  for (const point of points) {
    if (!passes(point)) continue;
    const town = point.town ?? NO_TOWN;
    const townPoints = all.get(town);
    if (townPoints === undefined) all.set(town, [point]);
    else townPoints.push(point);
    if (inside(point, view)) {
      here.add(town);
      continue;
    }
    const group = by.get(town) ?? { n: 0, x: 0, y: 0 };
    group.n += point.count;
    group.x += point.lng * point.count;
    group.y += point.lat * point.count;
    by.set(town, group);
  }
  const cx = (view.west + view.east) / 2;
  const cy = (view.south + view.north) / 2;
  const squash = Math.cos((cy * Math.PI) / 180);
  return Array.from(by.entries())
    .map(([town, group]) => {
      const dx = (group.x / group.n - cx) * squash;
      const dy = group.y / group.n - cy;
      const fit = here.has(town);
      const townPoints = all.get(town) ?? [];
      return {
        town,
        count: group.n,
        fit,
        turn: Math.round((Math.atan2(dx, dy) * 180) / Math.PI),
        points: fit
          ? townPoints
          : townPoints.filter((point) => !inside(point, view)),
        label: `${fit ? "+" : ""}${grouped(group.n)}${ofList ? "" : " yours"}`,
        aria: fit
          ? `${countWords(group.n, ofList, "more ")} in ${town}, fit them all in view`
          : `${countWords(group.n, ofList)} in ${town}, move the map there`,
        distance: Math.hypot(dx, dy),
      };
    })
    .sort((a, b) => a.distance - b.distance || a.town.localeCompare(b.town))
    .map(({ distance: _, ...chip }) => chip);
}

export function extentOf(points: readonly OwnPoint[]): MapBounds | null {
  if (points.length === 0) return null;
  let west = Number.POSITIVE_INFINITY;
  let east = Number.NEGATIVE_INFINITY;
  let south = Number.POSITIVE_INFINITY;
  let north = Number.NEGATIVE_INFINITY;
  for (const { lng, lat } of points) {
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return { west, east, south, north };
}

export type MapMove =
  | { kind: "fit"; bounds: MapBounds }
  | { kind: "center"; longitude: number; latitude: number };

/** Where to take the map to show `extent`: a box, or one point's centre. */
export function moveTo(extent: MapBounds): MapMove {
  return extent.west === extent.east && extent.south === extent.north
    ? { kind: "center", longitude: extent.west, latitude: extent.south }
    : { kind: "fit", bounds: extent };
}

/**
 * The map's first move once your places are known: none when you are
 * located (the map opens on you) unless a list's link opened it, which
 * always opens on the list.
 */
export function firstView({
  extent,
  located,
  list,
}: {
  extent: MapBounds | null;
  located: boolean;
  list: boolean;
}): MapMove | null {
  if (extent === null) return null;
  if (located && !list) return null;
  return moveTo(extent);
}

/**
 * The chip a `/map?list=<id>` link shows in place of "Mine": the list's own
 * name, and whether it is one of the viewer's (a friend's list never lights
 * Mine, CC-6). Null without a list link.
 */
export function listChip({
  listId,
  list,
  viewerId,
}: {
  listId: string | null;
  list: { name: string; createdById: string } | null;
  viewerId: string | null;
}): { name: string; mine: boolean } | null {
  if (listId === null) return null;
  if (list === null) return { name: "List", mine: false };
  return {
    name: list.name,
    mine: viewerId !== null && list.createdById === viewerId,
  };
}
