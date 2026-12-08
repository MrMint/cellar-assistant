import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";
import { stripStyleBlocks } from "@/test-support/markup";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/map",
  useSearchParams: () => new URLSearchParams(),
}));

const { PlaceLookExtra } = await import("./PlaceQuickLook");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
const render = (node: ReactNode) =>
  stripStyleBlocks(
    renderToStaticMarkup(<Provider value={client}>{node}</Provider>),
  );

const place = {
  id: "p1",
  name: "Corner Taproom",
  primary_category: "taproom",
  categories: ["taproom"],
  location: { coordinates: [-89.4, 43.07] as [number, number] },
};

const extra = (
  viewer: {
    isFavorite: boolean;
    isVisited: boolean;
    wantToTry: boolean;
  } | null,
) =>
  render(
    <PlaceLookExtra
      place={place}
      origin={null}
      rank={null}
      href="/places/p1"
      viewer={viewer}
      onChanged={() => {}}
    />,
  );

/** The labels of the card's action tiles, in slot order. */
const tiles = (html: string): string[] => {
  const group = html.match(/aria-label="Actions"[\s\S]*$/)?.[0] ?? "";
  return [...group.matchAll(/<button[^>]*>[\s\S]*?<\/button>/g)].map(
    (button) =>
      (button[0].replace(/<[^>]+>/g, " ").match(/[A-Z][a-z]+(?: [a-z]+)*/) ?? [
        "",
      ])[0],
  );
};

describe("the quick card's four action tiles (Map board place, F-149)", () => {
  test("Want to try, Visited, Favorite, Share in fixed slots", () => {
    const html = extra({
      isFavorite: false,
      isVisited: false,
      wantToTry: true,
    });
    assert.deepEqual(tiles(html).slice(0, 4), [
      "Want to try",
      "Visited",
      "Favorite",
      "Share",
    ]);
    // Want to try reads the viewer's own state: on.
    assert.match(html, /aria-pressed="true"[^>]*>[\s\S]*?Want to try/);
  });

  test("slot one turns to Add photo once visited, and Visited reads on", () => {
    const html = extra({
      isFavorite: true,
      isVisited: true,
      wantToTry: false,
    });
    assert.deepEqual(tiles(html).slice(0, 4), [
      "Add photo",
      "Visited",
      "Favorite",
      "Share",
    ]);
  });

  test("no tiles until the card has answered for this place", () => {
    assert.doesNotMatch(extra(null), /aria-label="Actions"/);
  });
});
