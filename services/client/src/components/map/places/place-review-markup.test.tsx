/**
 * X27 / D28 — what a place under review renders, on every surface that shows
 * one: the badge, the place page's review panel, the drawer's note, the edit
 * form and the pin's label.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";
import { stripStyleBlocks } from "@/test-support/markup";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/places/p1",
  useSearchParams: () => new URLSearchParams(),
}));

const { PlaceReviewBadge } = await import("./PlaceReviewBadge");
const { PlaceReviewPanel, PlaceSuggestions } =
  await import("./PlaceReviewPanel");
const { PlaceDetailsContent } = await import("./PlaceDetailsContent");
const { CreatePlaceForm } = await import("./CreatePlaceForm");
const { PlaceActionsRow, PlaceRankBlock, PlaceWhereCard } =
  await import("./PlaceSections");
const { PlaceHero } = await import("./PlaceHero");
const { PlaceMenuSection } = await import("./PlaceMenuItems");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
const render = (node: ReactNode) =>
  stripStyleBlocks(
    renderToStaticMarkup(<Provider value={client}>{node}</Provider>),
  );

const panel = (
  overrides: Partial<Parameters<typeof PlaceReviewPanel>[0]> = {},
) =>
  render(
    <PlaceReviewPanel
      placeId="p1"
      status="PENDING"
      rejectionReason={null}
      refetch={() => {}}
      {...overrides}
    />,
  );

const suggestions = (
  overrides: Partial<Parameters<typeof PlaceSuggestions>[0]> = {},
) =>
  render(
    <PlaceSuggestions
      placeId="p1"
      categories={["wine_bar"]}
      description={null}
      suggestedCategories={[]}
      suggestedDescription={null}
      refetch={() => {}}
      {...overrides}
    />,
  );

describe("PlaceReviewBadge", () => {
  test("pending and rejected carry glyph, words and who can see them; shared carries nothing", () => {
    const pending = render(<PlaceReviewBadge status="PENDING" />);
    assert.match(pending, /Under review/);
    // F-72: the spoken label is the card's one wording (UNDER_REVIEW_LINE).
    assert.match(
      pending,
      /aria-label="Under review\. Only you see it until it(’|&#x27;|')s checked\."/,
    );
    assert.match(pending, /data-review-status="PENDING"/);
    assert.match(pending, /<svg/);

    const rejected = render(<PlaceReviewBadge status="REJECTED" />);
    assert.match(rejected, /Not approved/);

    assert.equal(render(<PlaceReviewBadge status="APPROVED" />), "");
    assert.equal(render(<PlaceReviewBadge status={null} />), "");
  });
});

describe("PlaceReviewPanel", () => {
  test("pending: under review, who sees it, and Edit — Delete is in ⋯ (L1-10)", () => {
    const html = panel();
    assert.match(html, /data-testid="place-review-panel"/);
    assert.match(html, /Under review/);
    assert.match(html, /Only you see it until it’s checked\./);
    assert.match(html, /href="\/places\/p1\/edit"/);
    assert.match(html, />Edit</);
    assert.match(html, /data-variant="outline"/);
    // FI3-18: a full-width outline Edit, under a clock, not an hourglass.
    assert.match(html, /class="[^"]*\bw-full"[^>]*data-variant="outline"/);
    assert.match(html, /lucide-clock/);
    assert.doesNotMatch(html, /lucide-hourglass/);
    assert.doesNotMatch(html, /Delete/);
  });

  test("rejected: the reviewer's short reason and Fix it, solid (PLC-43, D10)", () => {
    const html = panel({
      status: "REJECTED",
      rejectionReason: "Looks like a private residence.",
    });
    assert.match(html, /Not approved/);
    assert.match(html, />Looks like a private residence\.</);
    assert.match(html, /data-variant="default"[^>]*href="\/places\/p1\/edit"/);
    assert.match(html, />Fix it</);
    // FI3-16: Not approved carries an info circle, not a warning triangle.
    assert.match(html, /lucide-info/);
    assert.doesNotMatch(html, /lucide-triangle-alert/);
    assert.doesNotMatch(html, /Delete|Edit &amp; resubmit|Only you can see/);
  });

  test("approved renders nothing at all", () => {
    assert.equal(panel({ status: "APPROVED" }), "");
  });

  test("suggested kinds: dashed chips the creator taps, and a description offer — never applied for them", () => {
    const html = suggestions({
      categories: ["wine_bar"],
      suggestedCategories: [
        "cocktail_bar",
        "wine_bar",
        "beer_wine_and_spirits",
      ],
      suggestedDescription: "A snug natural-wine bar.",
    });
    assert.match(html, /Suggested kinds/);
    // Each chip is named by its kind, inside the Suggestions region.
    assert.match(html, /aria-label="Suggestions"/);
    assert.match(
      html,
      /<button[^>]*>(?:(?!<\/button>).)*Cocktail bar<\/button>/,
    );
    // Already on the place: not offered again.
    assert.doesNotMatch(html, />Wine Bar</);
    assert.match(html, />Beer, wine &amp; spirits</);
    assert.match(html, /border-dashed/);
    // F-185 (RV1-7): the dash is full ai (3:1 in both themes); ai/60 measured
    // 1.07:1 in dark.
    assert.match(html, /\bborder-ai border-dashed\b/);
    assert.doesNotMatch(html, /<button[^>]*border-ai\/\d+/);
    assert.match(html, /Use this description/);
    assert.match(html, /aria-label="Dismiss suggestions"/);
    // No review state for a shared place.
    assert.doesNotMatch(html, /Under review|Not approved/);
  });

  test("a description is not offered over the creator's own", () => {
    const html = suggestions({
      description: "Ours.",
      suggestedDescription: "Theirs.",
    });
    assert.equal(html, "");
  });
});

describe("the map drawer", () => {
  const props = {
    userInteraction: undefined,
    menuItems: [],
    loadingDetails: false,
    hasMenuItems: false,
    userId: "",
    variant: "desktop" as const,
    onClose: () => {},
    refetch: () => {},
    setInteraction: async () => null,
    enrichment: null,
    googlePhotos: [],
  };

  test("a pending place carries the badge and a line saying only you can see it", () => {
    const html = render(
      <PlaceDetailsContent
        {...props}
        place={{
          id: "p1",
          name: "Copper Lantern",
          categories: ["bar"],
          review_status: "PENDING",
        }}
      />,
    );
    assert.match(html, /Under review/);
    assert.match(html, /data-testid="drawer-review-note"/);
    assert.match(
      html,
      // F-57: the one wording for a place under review.
      /Only you see it until it’s checked\./,
    );
    assert.match(html, /Edit or delete/);
  });

  test("a shared place carries neither", () => {
    const html = render(
      <PlaceDetailsContent
        {...props}
        place={{
          id: "p1",
          name: "Copper Lantern",
          categories: ["bar"],
          review_status: "APPROVED",
        }}
      />,
    );
    assert.doesNotMatch(html, /Under review|drawer-review-note/);
  });
});

describe("Edit & resubmit", () => {
  const edit = {
    placeId: "p1",
    reviewStatus: "REJECTED" as const,
    rejectionReason: "Looks like a private residence.",
    values: {
      name: "Copper Lantern",
      categories: ["wine_bar", "speakeasy"],
      street_address: "1 Main St",
      locality: "Madison",
      region: "WI",
      postcode: "53703",
      country_code: "US",
      phone: "",
      website: "",
      description: "",
    },
  };

  test("starts from the place's own values, shows the reason, and sends for review — no Google pre-fill", () => {
    const html = render(
      <CreatePlaceForm latitude={43.07} longitude={-89.4} edit={edit} />,
    );
    assert.match(html, /value="Copper Lantern"/);
    assert.match(html, /value="1 Main St"/);
    assert.match(html, /Why it wasn&#x27;t approved/);
    assert.match(html, /Looks like a private residence\./);
    assert.match(html, /Send for review/);
    assert.match(html, /aria-label="Back to place"/);
    assert.doesNotMatch(
      html,
      /Add Place|Loading address|Pre-filled from Google/,
    );
    // A category outside the form's list is kept, not dropped on resubmit.
    assert.match(html, /Speakeasy/);
  });
});

describe("the place page's parts (J-36)", () => {
  const toggle = { on: false, pending: false, toggle: () => {} };
  const tiles = (extra: Record<string, unknown> = {}) =>
    render(
      <PlaceActionsRow
        placeId="p1"
        placeName="Copper Lantern"
        visited={toggle}
        loved={toggle}
        wantToTry={false}
        onShare={() => {}}
        {...extra}
      />,
    );
  const words = (html: string) =>
    [...html.matchAll(/<span class="truncate">([^<]+)<\/span>/g)].map(
      (m) => m[1],
    );

  test("four labelled tiles in fixed slots; Favorite replaces the title heart (PLC-30)", () => {
    const html = tiles();
    assert.deepEqual(words(html), [
      "Want to try",
      "Visited",
      "Favorite",
      "Share",
    ]);
    assert.equal((html.match(/aria-pressed="false"/g) ?? []).length, 3);
    assert.doesNotMatch(html, /aria-disabled/);
  });

  test("closed: Want to try is aria-disabled, not hidden (PLC-39)", () => {
    const html = tiles({ closed: true });
    assert.match(
      html,
      /aria-disabled="true" aria-describedby="place-closed-why"[^>]*>.*Want to try/,
    );
  });

  test("your place under review: no Want to try, Share off with its reason (L1-18)", () => {
    const html = tiles({ mine: true, shareable: false });
    assert.deepEqual(words(html), ["Visited", "Favorite", "Share"]);
    assert.match(
      html,
      /aria-disabled="true" aria-describedby="place-share-why"/,
    );
    assert.match(
      html,
      /id="place-share-why"[^>]*>Share opens once it’s checked</,
    );
  });

  const visitedTile = (html: string) =>
    html
      .match(/<button(?:(?!<\/button>).)*?<\/button>/g)
      ?.find((b) => b.includes(">Visited<")) ?? "";

  test("ranked: Visited is pressed and held, with its reason (W3-3, FI3-17)", () => {
    const html = tiles({ ranked: true });
    const visited = visitedTile(html);
    assert.match(visited, /aria-pressed="true"/);
    assert.match(
      visited,
      /aria-disabled="true" aria-describedby="place-ranked-visited-why"/,
    );
    assert.match(
      html,
      /id="place-ranked-visited-why"[^>]*>It’s on your list, so it counts as visited/,
    );
    // Recorded and ranked: still held while it's ranked.
    const both = visitedTile(
      tiles({
        ranked: true,
        visited: { on: true, pending: false, toggle: () => {} },
      }),
    );
    assert.match(both, /aria-describedby="place-ranked-visited-why"/);
  });

  test("slot 1 turns to Add photo once visited, ranked or yours (F-75)", () => {
    const add = { onAddPhoto: () => {} };
    // Not yet visited: still Want to try.
    assert.equal(words(tiles(add))[0], "Want to try");
    const visited = { on: true, pending: false, toggle: () => {} };
    for (const extra of [{ visited }, { ranked: true }, { mine: true }]) {
      assert.deepEqual(words(tiles({ ...add, ...extra })), [
        "Add photo",
        "Visited",
        "Favorite",
        "Share",
      ]);
    }
    // Add photo opens the camera: an action, not a toggle.
    const button =
      tiles({ ...add, visited })
        .match(/<button(?:(?!<\/button>).)*?<\/button>/g)
        ?.find((b) => b.includes(">Add photo<")) ?? "";
    assert.doesNotMatch(button, /aria-pressed/);
  });

  test("not ranked: Visited toggles freely, pressed only when visited", () => {
    const html = tiles({
      visited: { on: true, pending: false, toggle: () => {} },
    });
    assert.doesNotMatch(html, /place-ranked-visited-why/);
    const visited = visitedTile(html);
    assert.match(visited, /aria-pressed="true"/);
    assert.doesNotMatch(visited, /aria-disabled/);
  });

  const place = {
    id: "p1",
    name: "Copper Lantern",
    street_address: "118 King St",
    locality: "Madison",
    region: "WI",
    postcode: null,
    location: { coordinates: [-89.38, 43.07] as [number, number] },
  };

  test("Directions trails the address, with the distance in the meta (PLC-31)", () => {
    const ghost = render(<PlaceWhereCard place={place} distance="502 m" />);
    assert.match(ghost, /Madison, WI · 502 m/);
    const directionsOf = (html: string) =>
      /<a[^>]*target="_blank"[^>]*>/.exec(html)?.[0] ?? "";
    assert.match(directionsOf(ghost), /data-variant="outline"/);
    assert.match(ghost, />Directions<\/a>/);
    // The card is the Address region; the street opens the map (outline).
    assert.match(ghost, /aria-label="Address"/);
    // The link's name starts with the address it draws (WCAG 2.5.3).
    assert.match(
      ghost,
      /aria-label="118 King St, show Copper Lantern on the map"/,
    );
    assert.match(
      render(
        <PlaceWhereCard
          place={{
            ...place,
            street_address: null,
            locality: null,
            region: null,
          }}
          distance={null}
        />,
      ),
      /aria-label="No street address, show Copper Lantern on the map"/,
    );
    const solid = render(
      <PlaceWhereCard place={place} distance={null} directions="solid" />,
    );
    assert.match(directionsOf(solid), /data-variant="default"/);
    assert.doesNotMatch(solid, / · /);
  });

  test("the address's link is 44 px tall (VD-10)", () => {
    const html = render(<PlaceWhereCard place={place} distance={null} />);
    // The link lies over the whole of its box (`overlay`).
    assert.match(
      html,
      /<div class="relative [^"]*min-h-11[^"]*"><a[^>]*show Copper Lantern on the map/,
    );
  });

  test("a closed place has no Directions (PLC-39)", () => {
    const html = render(<PlaceWhereCard place={place} directions="none" />);
    assert.doesNotMatch(html, /Directions/);
  });

  test("Your rank names its list and wears the crown only at #1 (O-2, D23)", () => {
    const view = {
      rank: 12,
      of: 113,
      band: 5 as const,
      listId: "l1",
      listName: "Every place I've been, ranked",
    };
    const ranked = render(
      <PlaceRankBlock
        rank={view}
        addSolid={false}
        onAddToList={() => {}}
        onOpenBand={() => {}}
      />,
    );
    assert.match(ranked, /of 113 · Every place I&#x27;ve been, ranked/);
    assert.match(
      ranked,
      /aria-haspopup="dialog" aria-label="Your rank, Outstanding, #12 in Every place I&#x27;ve been, ranked"/,
    );
    assert.doesNotMatch(ranked, /rank-crown/);
    const top = render(
      <PlaceRankBlock
        rank={{ ...view, rank: 1 }}
        addSolid={false}
        onAddToList={() => {}}
      />,
    );
    assert.match(top, /data-slot="rank-crown"/);
  });

  test("not ranked: Not ranked and a solid Add to a list when it is the primary (D10)", () => {
    const html = render(
      <PlaceRankBlock rank={null} addSolid onAddToList={() => {}} />,
    );
    assert.match(html, /Not ranked/);
    assert.match(html, /data-variant="default"[^>]*>Add to a list</);
  });

  test("no photo: the hero is the map at the pin, never an empty plate (PLC-29)", () => {
    const html = render(
      <PlaceHero
        name="Copper Lantern"
        category="cocktail_bar"
        location={{ lat: 43.07, lng: -89.38 }}
        mapHref="/map?placeId=p1"
        rank={{ rank: 12, band: 4 }}
      />,
    );
    assert.match(html, /data-slot="place-hero-map"/);
    // The map opens the map at this place (Places-Place `map`).
    assert.match(
      html,
      /aria-label="Show Copper Lantern on the map"[^>]*href="\/map\?placeId=p1"|href="\/map\?placeId=p1"[^>]*aria-label="Show Copper Lantern on the map"/,
    );
    assert.match(html, /data-slot="place-hero-pin"[^>]*>.*#12/);
  });

  test("the sample: three compact lines, the ones that matter to you first (H5-86)", () => {
    const line = (id: string, extra: Record<string, unknown> = {}) => ({
      id,
      menu_item_name: `Line ${id}`,
      menu_item_description: `About ${id}`,
      menu_item_price: 9,
      menu_category: "Draft",
      detected_item_type: "beer",
      confidence_score: null,
      is_available: true,
      created_at: null,
      extracted_attributes: null,
      matched_item: null,
      search_name: null,
      can_correct_match: false,
      for_you: null,
      ...extra,
    });
    const html = render(
      <PlaceMenuSection
        placeId="p1"
        placeName="Copper Lantern"
        menuItems={[
          line("a"),
          line("b"),
          line("c"),
          line("d", {
            for_you: {
              your_score: null,
              cellar: { id: "c1", name: "Fridge" },
              friends_who_loved: [],
              friends_who_loved_count: 0,
              like_you_rated: null,
            },
          }),
        ]}
        menuItemCount={4}
        scanOffered={false}
      />,
    );
    assert.match(html, /data-slot="menu-sample"/);
    assert.doesNotMatch(html, /data-slot="menu-group"/);
    assert.doesNotMatch(html, /About a/);
    const names = [...html.matchAll(/>Line ([a-d])</g)].map((m) => m[1]);
    assert.deepEqual(names, ["d", "a", "b"]);
    assert.match(html, /In Fridge/);
  });

  test("no menu and no way to scan: no Menu section at all (noscan)", () => {
    const html = render(
      <PlaceMenuSection
        placeId="p1"
        placeName="Copper Lantern"
        menuItems={[]}
        menuItemCount={0}
        scanOffered={false}
      />,
    );
    assert.equal(html, "");
  });

  test("R-474: the desktop menu by section says what the menu says of a line, where it was read", () => {
    const line = (id: string, about: string | null) => ({
      id,
      menu_item_name: `Line ${id}`,
      menu_item_description: about,
      menu_item_price: 9,
      menu_category: "Draft",
      detected_item_type: "beer",
      confidence_score: null,
      is_available: true,
      created_at: null,
      extracted_attributes: null,
      matched_item: null,
      search_name: null,
      can_correct_match: false,
      for_you: null,
    });
    const html = render(
      <PlaceMenuSection
        placeId="p1"
        placeName="Copper Lantern"
        menuItems={[line("a", "Dry, with orange peel"), line("b", null)]}
        menuItemCount={2}
        scanOffered={false}
        bySection
      />,
    );
    const rows = html.split('data-slot="menu-line"').slice(1);
    assert.equal(rows.length, 2);
    assert.match(rows[0] ?? "", /line-clamp-2[^>]*>Dry, with orange peel</);
    assert.doesNotMatch(rows[1] ?? "", /line-clamp-2/);
  });

  test("F-120 (DSB-34): the desktop menu by section still says when more failed to load", () => {
    const line = (id: string) => ({
      id,
      menu_item_name: `Line ${id}`,
      menu_item_description: null,
      menu_item_price: 9,
      menu_category: "Draft",
      detected_item_type: "beer",
      confidence_score: null,
      is_available: true,
      created_at: null,
      extracted_attributes: null,
      matched_item: null,
      search_name: null,
      can_correct_match: false,
      for_you: null,
    });
    const html = render(
      <PlaceMenuSection
        placeId="p1"
        placeName="Copper Lantern"
        menuItems={[line("a"), line("b")]}
        menuItemCount={40}
        hasMore
        onLoadMore={() => {}}
        loadMoreError="Couldn't load more of the menu"
        scanOffered={false}
        bySection
      />,
    );
    assert.match(html, /data-slot="place-menu-section"/);
    assert.match(html, /Couldn(&#x27;|')t load more of the menu/);
    assert.match(html, /Load more/);
    // H5C-mapb-3: each section's list is named by the section.
    assert.match(html, /<ul[^>]*aria-label="Draft"/);
  });
});
