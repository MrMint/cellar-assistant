/**
 * VJ-6: a picture that does not load is the kind's glyph or plate, never the
 * browser's broken-image mark, in every list that draws one.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { ReactNode } from "react";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, prefetch: () => {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Place } = await import("@/components/app/icons");
const { DrinkSoonRows } =
  await import("@/app/(authenticated)/cellars/(list)/DrinkSoonPanel");
const { BottleThumb } = await import("@/components/cellar/BottleThumb");
const { CellarIndexCard } =
  await import("@/components/cellar/list/CellarIndexCard");
const { PinnedRow } = await import("@/components/favorites/pinned");
const { ResultRow } = await import("@/components/search/sections/ResultRow");
const { CandidateThumb } = await import("@/components/tier-list/AddEntryModal");
const { PlaceRow } = await import("./PlaceRow");

const url = "http://localhost/gone.jpg";
const at = { key: "k", href: "/x", title: "Demo", name: "Demo" };

/** Each surface, and what stands in for its picture. */
const surfaces: [string, ReactNode, string][] = [
  [
    "Drink soon",
    <DrinkSoonRows
      key="s"
      rows={[
        {
          ...at,
          id: "b",
          type: "WINE",
          photoUrl: url,
          placeholder: null,
          meta: "Sealed",
          where: "",
          count: 1,
          due: "next",
          until: null,
          typical: false,
        },
      ]}
    />,
    "a span svg.text-glyph",
  ],
  [
    "Cellars card strip",
    <CellarIndexCard
      key="s"
      card={{
        id: "c",
        name: "Home",
        mine: true,
        owner: null,
        sharedWith: [],
        privacy: null,
        place: null,
        bottles: 1,
        open: 0,
        finished: 0,
        kinds: [],
        mosaic: [
          {
            key: "b",
            type: "WINE",
            name: "Demo",
            photoUrl: url,
            photoPlaceholder: null,
            plate: null,
          },
        ],
      }}
    />,
    '[data-slot="cellar-card-mosaic"] [data-slot="label-plate"]',
  ],
  [
    "A bottle's row",
    <BottleThumb
      key="s"
      cell={
        {
          type: "WINE",
          item: { name: "Demo", displayImageUrl: url },
        } as unknown as Parameters<typeof BottleThumb>[0]["cell"]
      }
    />,
    '[data-slot="label-plate"]',
  ],
  [
    "Favorites",
    <PinnedRow
      key="s"
      row={{ ...at, meta: "", photoUrl: url, glyph: Place }}
    />,
    '[data-slot="pinned-thumb"] svg',
  ],
  [
    "Add a wine",
    <CandidateThumb key="s" entityType="wine" photoUrl={url} />,
    '[data-slot="candidate-thumb"] svg',
  ],
  [
    "A search result",
    <ResultRow
      key="s"
      row={{
        ...at,
        thumb: { kind: "image", url, placeholder: null },
        look: { kind: "item", itemId: "i", itemType: "WINE" },
      }}
    />,
    ".size-14 svg",
  ],
  [
    "A recipe's search result",
    <ResultRow key="s" row={{ ...at, thumb: { kind: "external", url } }} />,
    ".size-14 svg",
  ],
  [
    "A place's row",
    <PlaceRow key="s" name="Demo" where="Here" glyph={Place} photoUrl={url} />,
    ".size-10 svg",
  ],
];

// A real image is not complete while it loads; happy-dom's always is.
let complete = false;
Object.defineProperty(HTMLImageElement.prototype, "complete", {
  configurable: true,
  get: () => complete,
});

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  complete = false;
  await act(async () => root.unmount());
  host.remove();
});
after(async () => {
  await GlobalRegistrator.unregister();
});

describe("a picture that does not load", () => {
  for (const [name, node, standIn] of surfaces)
    test(name, async () => {
      await act(async () => root.render(node));
      const image = host.querySelector("img");
      assert.ok(image, "the picture is tried first");
      await act(async () => {
        image.dispatchEvent(new Event("error"));
      });
      assert.equal(host.querySelector("img"), null);
      assert.ok(host.querySelector(standIn), host.innerHTML);
    });

  test("a recipe's that failed before the page could listen", async () => {
    complete = true;
    await act(async () =>
      root.render(
        <ResultRow row={{ ...at, thumb: { kind: "external", url } }} />,
      ),
    );
    assert.equal(host.querySelector("img"), null);
    assert.ok(host.querySelector(".size-14 svg"));
  });
});
