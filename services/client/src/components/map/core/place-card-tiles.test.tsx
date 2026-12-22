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

const { PlaceLookExtra, PlaceQuickCard } = await import("./PlaceQuickLook");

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
      viewer={viewer}
      onChanged={() => {}}
      onAddToList={() => {}}
    />,
  );

const ranked = {
  rank: 3,
  band: 4 as const,
  listId: "l1",
  listName: "Bars",
  of: 12,
};

const card = (rank: typeof ranked | null) =>
  render(
    <PlaceQuickCard
      place={place}
      origin={null}
      rank={rank}
      viewer={{ isFavorite: false, isVisited: false, wantToTry: false }}
      href="/places/p1"
      position={2}
      total={5}
      onStep={() => {}}
      onClose={() => {}}
      onChanged={() => {}}
      onAddToList={() => {}}
    />,
  );

/** The `data-variant` of the element whose text is `label`. */
const variantOf = (html: string, label: string): string | null =>
  html.match(
    new RegExp(
      `data-variant="([a-z]+)"[^>]*>(?:(?!</(?:a|button)>)[\\s\\S])*${label}`,
    ),
  )?.[1] ?? null;

describe("the map's quick card (Map board place, F-180)", () => {
  test("a bottom card over the live map: no modal, no scrim", () => {
    const html = card(null);
    assert.match(html, /data-slot="place-quick-card"/);
    assert.match(html, /aria-modal="false"/);
    assert.match(html, /fixed inset-x-0 bottom-/);
    assert.doesNotMatch(html, /backdrop-blur|bg-scrim/);
  });

  test("the pager, the counter and Close; the name row opens the page", () => {
    const html = card(null);
    assert.match(html, /aria-label="Previous place"/);
    assert.match(html, /aria-label="Next place"/);
    assert.match(html, />2 of 5</);
    assert.match(html, /aria-label="Close"/);
    assert.match(
      html,
      /href="\/places\/p1"[^>]*aria-label="Open Corner Taproom"|aria-label="Open Corner Taproom"[^>]*href="\/places\/p1"/,
    );
  });

  test("ranked and away: the way there is the one solid", () => {
    const html = card(ranked);
    assert.equal(variantOf(html, "To the pin"), "default");
    assert.equal(html.match(/data-variant="default"/g)?.length, 1);
  });

  test("not ranked: a solid Add to a list opens the picker, To the pin outlined", () => {
    const html = card(null);
    assert.match(
      html,
      /<button[^>]*aria-haspopup="dialog"[^>]*data-variant="default"[^>]*>Add to a list<\/button>|<button[^>]*data-variant="default"[^>]*aria-haspopup="dialog"[^>]*>Add to a list<\/button>/,
    );
    // It is a button that opens the list picker, not a link to the page.
    assert.doesNotMatch(html, /<a[^>]*>Add to a list</);
    assert.equal(variantOf(html, "To the pin"), "outline");
  });

  test("the tiles' labels are the board's micro size, so Want to try fits", () => {
    const html = card(null);
    assert.match(html, /class="t-micro[^"]*"[^>]*>[\s\S]*?Want to try/);
  });
});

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
