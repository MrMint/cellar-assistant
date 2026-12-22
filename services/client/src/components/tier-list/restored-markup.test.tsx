/**
 * Render tests for the tier-list page and board (J-26): the header, tabs,
 * dock, band heads and rows, and the Add entry rows.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";
import { TooltipProvider } from "@/components/ui/tooltip";
import { stripStyleBlocks } from "@/test-support/markup";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/tier-lists/tl-1",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("nuqs", () => ({
  parseAsStringLiteral: () => ({ withDefault: (value: string) => value }),
  useQueryState: (key: string) => [key === "tab" ? "rankings" : null, () => {}],
}));

const { TierListView } = await import("./TierListView");
const { TierListViewPage } = await import("./TierListViewPage");
const { CandidateRow } = await import("./AddEntryModal");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
// `TooltipProvider` stands in for the app's own (`AppClientProviders`).
const render = (node: ReactNode) =>
  stripStyleBlocks(
    renderToStaticMarkup(
      <Provider value={client}>
        <TooltipProvider>{node}</TooltipProvider>
      </Provider>,
    ),
  );

const items = Array.from({ length: 12 }, (_, i) => ({
  id: `row-${i}`,
  band: i < 11 ? 5 : 0,
  position: i,
  name: `Entry ${i + 1}`,
  subtitle: i === 0 ? "Wine bar · Austin" : "",
  href: `/places/p-${i}`,
  ownerScore: i === 0 ? 4 : null,
  viewerScore: i === 0 ? 4 : i === 1 ? 2.5 : null,
  publicRating: i === 0 ? 4.6 : null,
  publicRatingCount: i === 0 ? 1234 : null,
}));

// The dock's move buttons, as TierListView names them (F-91). The tests
// below assert they are absent until a row is picked; a static render can't
// pick one, so the guard test reads the source to prove these labels are the
// ones the dock draws. Without it, a rename turns every absence check into
// one that passes without testing anything (H5-169).
const MOVE_BUTTON = /aria-label="Move (up|down) one"/;

const data = {
  id: "tl-1",
  name: "Best Bars",
  description: "Where to go",
  privacy: "FRIENDS",
  listType: "place",
  isOwner: true,
  createdById: "me",
  itemCount: items.length,
  items,
  history: null,
};

describe("TierListView (rows and scrubber)", () => {
  test("a row leads with its item's picture, the rank a band badge on it", () => {
    const rows = [
      { ...items[0], photoUrl: "https://files.test/row-0.jpg" },
      ...items.slice(1),
    ];
    const html = render(
      <TierListView
        tierListId="tl-1"
        items={rows}
        listType="wine"
        isOwner
        viewerIsOwner
      />,
    );
    const tiles = html.match(
      /<span aria-hidden="true" data-slot="rank-tile"(?:(?!data-slot="rank-tile").)*?data-slot="rank-badge"[^>]*>#\d+<\/span><\/span>/gs,
    );
    assert.equal(tiles?.length, rows.length, "one tile per row");
    const [first, second] = tiles ?? [];
    // The photo: a 48px square, cropped to fill.
    assert.match(first ?? "", /class="relative flex size-12 shrink-0"/);
    assert.match(
      first ?? "",
      /data-slot="row-photo"[^>]*rounded-sm[^>]*>\s*<img[^>]*alt=""[^>]*class="object-cover"[^>]*row-0\.jpg/,
    );
    assert.doesNotMatch(first ?? "", /data-slot="row-glyph"/);
    // The badge: "#1" in its band's solid fill with a card-coloured edge,
    // and the owner's crown on their #1.
    assert.match(
      first ?? "",
      /data-slot="rank-badge" class="[^"]*outline-2 outline-card[^"]*text-on-band[^"]*bg-band-5[^"]*">#1</,
    );
    assert.match(first ?? "", /data-slot="crown"/);
    // No photo: the kind's glyph on raised, still badged, no crown.
    assert.doesNotMatch(second ?? "", /<img/);
    assert.match(
      second ?? "",
      /data-slot="row-photo"[^>]*bg-raised[^>]*><svg[^>]*data-slot="row-glyph"/,
    );
    assert.match(second ?? "", /<svg[^>]*class="[^"]*lucide-kit-wine/);
    assert.match(second ?? "", /data-slot="rank-badge"[^>]*bg-band-5[^>]*>#2</);
    assert.doesNotMatch(second ?? "", /data-slot="crown"/);
    // Unrated: a neutral badge, still edged.
    assert.match(
      html,
      /data-slot="rank-badge" class="[^"]*outline-card[^"]*bg-raised text-ink-2[^"]*">#12</,
    );
  });

  test("LISTS-15: everyone's order says everyone's rating, under the list's own glyph", () => {
    const html = render(
      <TierListView
        tierListId="tl-1"
        items={items.map((item, i) => ({
          ...item,
          publicRating: i === 0 ? null : 3.8,
        }))}
        listType="wine"
        isOwner
        order="crowd"
      />,
    );
    assert.match(html, />Everyone 3\.8</);
    assert.match(html, />No ratings yet · /);
    assert.match(html, /data-slot="row-glyph"/);
    assert.doesNotMatch(html, /lucide-map-pin/);
    assert.match(html, /<svg[^>]*class="[^"]*lucide-kit-wine/);
    // LISTS-24: no bare "rated" whose rater nobody can tell.
    assert.doesNotMatch(html, /, rated 3\.8/);
  });

  test("arranging: every band drawn, Unrated when used, the owner's #1 crowned, handles named", () => {
    const html = render(
      <TierListView tierListId="tl-1" items={items} isOwner arranging />,
    );
    // Bands never collapse: the empty ones say so (J-26, light band titles).
    for (const label of [
      "Outstanding",
      "Very good",
      "Good",
      "Mediocre",
      "Bad",
    ]) {
      assert.match(html, new RegExp(`<h3[^>]*font-light[^>]*>${label}</h3>`));
    }
    assert.match(html, />Nothing in Very good yet</);
    // A band's region is named by the band alone (the board outline).
    assert.match(html, /<section aria-label="Very good"/);
    // Unrated: drawn because something sits in it; one rank is not a range.
    assert.match(html, /<h3[^>]*>Unrated<\/h3>/);
    assert.match(html, /<section aria-label="Unrated"/);
    assert.match(html, /<section aria-label="Outstanding"/);
    assert.match(html, />1 · #12</);
    assert.match(html, />11 · #1–11</);
    // One crown, on the owner's #1; every row's tile says its rank.
    assert.equal(html.match(/data-slot="crown"/g)?.length, 1);
    assert.match(html, /data-slot="rank-badge"[^>]*>#11</);
    assert.match(
      html,
      /aria-label="Entry 1, #1 in Outstanding, Wine bar · Austin, tap to pick up"/,
    );
    assert.match(html, /<button[^>]*aria-label="Reorder Entry 1"/);
    // Removal lives in the band sheet, not on the row.
    assert.doesNotMatch(html, /aria-label="Remove /);
    // Arranging, a row is not a link: a stray tap must not navigate away.
    assert.doesNotMatch(html, /href="\/places\/p-0"/);
    // The edit bar: what to do, then Done. Moves wait for a pick.
    assert.match(html, /role="region" aria-label="Rearranging"/);
    assert.match(html, />Drag ≡ or tap a place to move it</);
    assert.match(html, />Done<\/button>/);
    assert.doesNotMatch(html, MOVE_BUTTON);
    // The scrubber: drawn left of the rows, read after the bands (the
    // board's order); a grip, no number on it (LST-5).
    assert.match(
      html,
      /data-slot="band-bar"[\s\S]*-order-1[^>]*>[\s\S]*?data-slot="scrubber"/,
    );
    assert.match(html, /role="slider"[^>]*aria-label="Move through the list"/);
  });

  test("guard: the move-button labels these tests rule out are the dock's", () => {
    // The picked state is client-only, so read the dock's source: both
    // labels must still be there, or the absence checks test nothing.
    const source = readFileSync(
      new URL("./TierListView.tsx", import.meta.url),
      "utf8",
    );
    for (const label of ["Move up one", "Move down one"]) {
      const attr = `aria-label="${label}"`;
      assert.ok(source.includes(attr), `TierListView no longer draws ${attr}`);
      assert.match(attr, MOVE_BUTTON);
    }
  });

  test("read-only by default — the owner's too — and every row opens its entry", () => {
    for (const html of [
      render(<TierListView tierListId="tl-1" items={items} isOwner />),
      render(<TierListView tierListId="tl-1" items={items} isOwner={false} />),
      // Arrange is the owner's: a non-owner asking for it gets none.
      render(
        <TierListView
          tierListId="tl-1"
          items={items}
          isOwner={false}
          arranging
        />,
      ),
    ]) {
      assert.doesNotMatch(html, /aria-label="(Remove|Reorder) /);
      assert.doesNotMatch(html, MOVE_BUTTON);
      assert.doesNotMatch(html, /aria-roledescription="sortable"/);
      assert.doesNotMatch(html, /aria-label="Rearranging"/);
      assert.match(html, /href="\/places\/p-0"/);
      assert.match(html, />Entry 1</);
    }
  });

  test("CROSS-LOT 1: on someone else's list no crown, and the viewer's own score rides in the where line", () => {
    const friend = render(
      <TierListView tierListId="tl-1" items={items} isOwner={false} />,
    );
    assert.doesNotMatch(friend, /data-slot="crown"/);
    assert.match(friend, />You 2\.5</);
    // On your own list your score is the owner's: no You.
    const own = render(
      <TierListView tierListId="tl-1" items={items} isOwner />,
    );
    assert.doesNotMatch(own, />You \d/);
  });

  test("search and the Filter sheet narrow the rows; no match says so and offers a way back", () => {
    const one = render(
      <TierListView tierListId="tl-1" items={items} isOwner query="entry 12" />,
    );
    assert.match(one, />Entry 12</);
    assert.doesNotMatch(one, />Entry 1</);
    // Ranks survive the narrowing; the region counts what is shown.
    assert.match(one, /<h3[^>]*>Unrated<\/h3>/);
    assert.match(one, />1 of 12 places</);
    const none = render(
      <TierListView
        tierListId="tl-1"
        items={items}
        isOwner
        query="zzz"
        onClearSearch={() => {}}
      />,
    );
    assert.match(none, /No place matches “zzz”/);
    assert.match(none, />Clear search</);
    const onlyBad = render(
      <TierListView
        tierListId="tl-1"
        items={items}
        isOwner
        filter={{ near: null, picked: { band: ["1"] } }}
        onClearFilters={() => {}}
      />,
    );
    assert.match(onlyBad, />No places match</);
    assert.match(onlyBad, />Clear filters</);
  });
});

describe("TierListViewPage (header, tabs and dock — J-26)", () => {
  const insights = {
    items: [],
    aiInsights: null,
    contentUpdatedAt: null,
    showPlaceStats: true,
  };

  test("owner of a place list: the name, who sees it, Ranked, Arrange, and the dock", () => {
    const html = render(
      <TierListViewPage data={data} insightsData={insights} />,
    );
    // F-49: AppBar's title style (t-screen), beside Back (FI3-20a).
    assert.match(html, /<h1[^>]*t-screen[^>]*>Best Bars</);
    assert.match(html, />Friends · 12 places</);
    // LST-1: map, share and details live behind one ⋯, not in the header.
    assert.match(
      html,
      /aria-label="More for this list: edit order, map, share, details"/,
    );
    assert.doesNotMatch(html, /tierLists=/);
    assert.doesNotMatch(html, /href="\/tier-lists\/tl-1\/edit"/);
    // "Ranked", not "Rankings" (J-29 reads the same word).
    // The board's segments: a group "Show" of pressed buttons.
    assert.match(html, /<fieldset[^>]*><legend class="sr-only">Show<\/legend>/);
    assert.match(
      html,
      /<button type="button" aria-pressed="true"[^>]*>Ranked</,
    );
    assert.match(html, /aria-pressed="false"[^>]*>Insights</);
    assert.doesNotMatch(html, />Rankings</);
    assert.match(html, />Insights</);
    // LST-26: the order is one button; Edit order sits in its sheet.
    assert.match(html, /aria-label="Arrange: By rank"[^>]*>By rank</);
    assert.doesNotMatch(html, />Edit order</);
    // LST-6: search waits for a pull, so no field sits in the header.
    assert.doesNotMatch(html, /placeholder="Search this list"/);
    // LST-3: the dock — Filter, Near me, and the one primary, Add.
    assert.match(html, /role="toolbar" aria-label="List actions"/);
    assert.match(html, /aria-label="Filter" aria-pressed="false"/);
    assert.match(html, /aria-label="Near me: asks for your location"/);
    assert.match(html, />Add a place<\/button>/);
    assert.match(html, /href="#list-actions"[^>]*>Skip to the list actions</);
    // FI3-8 / FI3-20b: the dock is the page's foot, not the tab panel's:
    // pushed down (mt-auto) and stuck flush on the tab bar (-bottom-4).
    const dock = html.slice(
      html.indexOf('role="toolbar" aria-label="List actions"') - 400,
    );
    assert.ok(
      html.lastIndexOf('role="tabpanel"') <
        html.indexOf('aria-label="List actions"'),
      "the dock sits after the tab panels",
    );
    assert.match(dock, /class="[^"]*sticky -bottom-4[^"]*mt-auto/);
    // Moving and removing live in Edit order (DECISIONS 41).
    assert.doesNotMatch(html, /aria-label="(Lock|Unlock) editing"/);
    assert.doesNotMatch(html, /aria-label="(Remove|Reorder) /);
  });

  test("R-56: under 375 the dock's glyphs go, so its three labels fit", () => {
    const html = render(
      <TierListViewPage data={data} insightsData={insights} />,
    );
    const dock = html.slice(html.indexOf('aria-label="List actions"'));
    const glyphs = dock.match(/<svg[^>]*>/g)?.slice(0, 3) ?? [];
    assert.equal(glyphs.length, 3);
    for (const glyph of glyphs) assert.match(glyph, /max-\[374px\]:hidden/);
    for (const label of ["Filter", "Near me", "Add a place"])
      assert.ok(dock.includes(label));
  });

  test("an owner's empty list asks for its first entry", () => {
    const html = render(
      <TierListViewPage
        data={{ ...data, items: [], itemCount: 0 }}
        insightsData={insights}
      />,
    );
    assert.match(html, />Nothing ranked yet</);
    assert.match(html, />Add a place</);
    // LISTS-10: the tasted way in waits to know there is something in it.
    assert.doesNotMatch(html, />Add from (what|where) you’ve/);
    // No count at zero, and no dock or Arrange with nothing to arrange.
    assert.match(html, />Friends<\/p>/);
    assert.doesNotMatch(
      html,
      /aria-label="List actions"|aria-label="Arrange: /,
    );
  });

  test("not the owner, private, item list: none of the owner controls", () => {
    const html = render(
      <TierListViewPage
        data={{ ...data, isOwner: false, privacy: "PRIVATE", listType: "wine" }}
        insightsData={insights}
      />,
    );
    assert.doesNotMatch(html, /Add a wine|Edit order/);
    assert.doesNotMatch(html, /Near me/);
    assert.doesNotMatch(html, /tierLists=/);
    assert.doesNotMatch(html, /\/edit"/);
    assert.match(html, />Private · 12 wines</);
    assert.match(html, /aria-label="Filter"/);
  });
});

describe("Add entry rows (X23, X16)", () => {
  const row = {
    id: "w1",
    entityType: "wine" as const,
    name: "Barolo",
    subtitle: "Nebbiolo · 2016",
    myScore: 4 as number | null,
  };

  test("the whole row is a checkbox, and says where the entry lands", () => {
    const html = render(
      <CandidateRow
        row={row}
        onList={false}
        busy={false}
        onToggle={() => {}}
      />,
    );
    assert.match(
      html,
      /^<button type="button" role="checkbox" aria-checked="false" data-slot="add-entry-candidate"[^>]*>[\s\S]*>Barolo<[\s\S]*Nebbiolo · 2016[\s\S]*data-slot="band-marker"[\s\S]*>Very good<\/span><\/span><span aria-hidden="true" data-slot="candidate-check"[\s\S]*<\/button>$/,
    );
    assert.doesNotMatch(html, /disabled=""/);
    const unrated = render(
      <CandidateRow
        row={{ ...row, myScore: null }}
        onList={false}
        busy={false}
        onToggle={() => {}}
      />,
    );
    // LST-86: an unrated row carries no band mark (the band step asks).
    assert.doesNotMatch(unrated, /Unrated|candidate-band/);
    assert.doesNotMatch(html, /You /);
  });

  test("picked: checked; a suggestion says why before what it is", () => {
    const html = render(
      <CandidateRow
        row={{ ...row, reason: "In Garage · 2 bottles" }}
        onList={false}
        picked
        busy={false}
        onToggle={() => {}}
      />,
    );
    assert.match(html, /aria-checked="true"/);
    assert.match(html, />In Garage · 2 bottles · Nebbiolo · 2016</);
  });

  test("already on the board: On this list, and nothing to press", () => {
    const html = render(
      <CandidateRow row={row} onList busy={false} onToggle={() => {}} />,
    );
    assert.match(html, /disabled=""/);
    assert.match(html, />On this list</);
  });
});
