/**
 * F-232 (F-175, FR-13): in miles, the desktop Filter panel's Near me chips
 * read the clean thresholds ("Within 1 mi", "Within 5 mi") and filter at the
 * distance they name, never a kilometre radius read in miles ("Within 1.2 mi").
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/tier-lists/tl-1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

window.matchMedia = ((query: string) => ({
  matches: query.includes("min-width"),
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

mock.module("@/lib/feedback", () => ({
  feedback: () => {},
  HapticOverlay: () => null,
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { NO_FILTER, NEAR_RADII_MI } = await import("../adapter");
const { ListFilterPanel } = await import("./ListFilterPanel");

import type { ReactNode } from "react";
import type { ListFilter } from "../adapter";
import type { TierListItemDisplay } from "../types";

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  window.localStorage.removeItem("ca-units");
});

const render = async (node: ReactNode) => {
  await act(async () => {
    root.render(node);
    await new Promise((r) => setTimeout(r, 0));
  });
};

const ORIGIN = { latitude: 43.07, longitude: -89.4 };
/** About 1.5 km (0.93 mi) north of the origin: inside 1 mi, outside 1.2 mi's 2 km too. */
const place = (id: string, northKm: number): TierListItemDisplay => ({
  id,
  band: 4,
  position: 0,
  name: `Place ${id}`,
  subtitle: "",
  href: `/places/p-${id}`,
  ownerScore: null,
  viewerScore: null,
  publicRating: null,
  publicRatingCount: null,
  facets: {
    kind: "Pub",
    city: "Madison",
    state: "WI",
    style: null,
    country: null,
    maker: null,
  },
  location: {
    latitude: ORIGIN.latitude + northKm / 111.2,
    longitude: ORIGIN.longitude,
  },
});
// 1.5 km is inside 1 mi; 1.8 km is outside 1 mi (1.61 km) but inside 2 km.
const ROWS = [place("1", 1.5), place("2", 1.8), place("3", 7)];

const nearChips = () =>
  Array.from(
    document.querySelectorAll<HTMLElement>(
      '[role="group"][aria-label="Near me"] button',
    ),
  );

describe("ListFilterPanel Near me in miles (F-232)", () => {
  test("chips read clean mile thresholds and count at the radius they name", async () => {
    window.localStorage.setItem("ca-units", "mi");
    await render(
      <ListFilterPanel
        items={ROWS}
        listType="place"
        filter={NO_FILTER}
        onFilterChange={() => {}}
        origin={ORIGIN}
        onClose={() => {}}
      />,
    );
    const labels = nearChips().map((chip) => chip.getAttribute("aria-label"));
    assert.deepEqual(labels, [
      "Within 1 mi, 1 entry",
      "Within 5 mi, 3 entries",
    ]);
  });

  test("a chip filters at the mile radius it names", async () => {
    window.localStorage.setItem("ca-units", "mi");
    const seen: ListFilter[] = [];
    await render(
      <ListFilterPanel
        items={ROWS}
        listType="place"
        filter={NO_FILTER}
        onFilterChange={(filter) => seen.push(filter)}
        origin={ORIGIN}
        onClose={() => {}}
      />,
    );
    await act(async () => nearChips()[0]?.click());
    assert.equal(seen.at(-1)?.near, NEAR_RADII_MI[0]);
  });

  test("in kilometres the chips keep the board's 2 km and 10 km", async () => {
    window.localStorage.setItem("ca-units", "km");
    await render(
      <ListFilterPanel
        items={ROWS}
        listType="place"
        filter={NO_FILTER}
        onFilterChange={() => {}}
        origin={ORIGIN}
        onClose={() => {}}
      />,
    );
    const labels = nearChips().map((chip) => chip.getAttribute("aria-label"));
    assert.deepEqual(labels, [
      "Within 2 km, 2 entries",
      "Within 10 km, 3 entries",
    ]);
  });
});
