/**
 * Home "Today" (X10), server-rendered: what each section draws from its data
 * — the inbox rows and where they go, the tray's N07 wording, Continue's
 * Pour, Drink soon's labelled window (D29), the feed's sentences and its
 * empty state, the D14 pre-prompt, and the search sheet's Close.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";
import { stripStyleBlocks, stripTags } from "@/test-support/markup";

mock.module("next/image", () => ({
  default: (props: { alt: string }) => (
    <span data-next-image="art" data-alt={props.alt} />
  ),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({
    replace: () => {},
    push: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/",
  useServerInsertedHTML: () => {},
  useSearchParams: () => new URLSearchParams(),
}));

let geo = {
  location: null as { latitude: number; longitude: number } | null,
  loading: false,
  error: null as string | null,
  permission: "prompt" as string,
  requested: false,
  dismissed: false,
};
mock.module("@/components/map/hooks/useGeolocation", () => ({
  useGeolocation: () => ({ ...geo, request: () => {}, dismiss: () => {} }),
}));

const { HomeInbox } = await import("./HomeInbox");
const { ContinueSection } = await import("./ContinueShelf");
const { ActivityFeed, ActivityLoadError, ActivityLoading, FriendsFeed } =
  await import("./FriendsFeed");
const { NearbySection, HOME_LOCATION_COPY } = await import("./NearbySection");
const { CountDoor } = await import("./CountDoor");
const { DrinkTonightPending } = await import("./DrinkTonight");
const { TodayHeader } = await import("./TodayHeader");
const { HomeColumns, HomeSlot, NewPersonHero, ShortcutChips } =
  await import("./HomeLayout");
const { TodayShell } = await import("./TodayShell");
const { WhereBlock } = await import("@/app/(authenticated)/(home)/WhereBlock");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
const render = (node: ReactNode) =>
  stripStyleBlocks(
    renderToStaticMarkup(<Provider value={client}>{node}</Provider>),
  );
const text = (html: string) => stripTags(html, " ").replace(/\s+/g, " ");

type Job = Parameters<typeof HomeInbox>[0]["initialJobs"][number];
const job = (overrides: Partial<Job>): Job => ({
  __typename: "AiJob",
  id: "MENU_SCAN:s1",
  kind: "MENU_SCAN",
  status: "RUNNING",
  subjectId: "s1",
  itemType: null,
  placeId: null,
  placeName: null,
  count: null,
  tierListName: null,
  recipeId: null,
  recipeName: null,
  startedAt: "2026-10-09T12:00:00.000Z",
  finishedAt: null,
  failureCode: null,
  failureReason: null,
  retryAt: null,
  ...overrides,
});

describe("TodayHeader", () => {
  test("one h1 in t-large, and a search field that opens the sheet (H-40, HOM-7)", () => {
    const html = render(<TodayHeader displayName="Riley Park" />);
    assert.equal(html.match(/<h1\b/g)?.length, 1);
    assert.match(html, /<h1 class="t-large\b/);
    assert.match(html, /href="\/search"/);
    assert.match(html, /aria-label="Search items, places, lists"/);
    const words = text(html);
    assert.match(words, /Items, places, lists/);
    assert.doesNotMatch(words, /Bottles, places/);
    assert.match(words, /Scan/);
    assert.match(words, /Photo/);
  });

  test("the field: edge-2 outline, 44 targets, ink glyphs named for what they do (A11Y-12, W-18, HOM-8)", () => {
    const html = render(<TodayHeader displayName="Riley Park" />);
    const field = /<div data-slot="home-search" class="([^"]*)"/.exec(
      html,
    )?.[1];
    assert.ok(field?.split(" ").includes("border-edge-2"), field);
    assert.ok(field?.split(" ").includes("h-[46px]"), "44 inside its border");
    assert.match(html, /aria-label="Scan a barcode"/);
    assert.match(html, /aria-label="Search by photo"/);
    assert.doesNotMatch(html, /text-act-ink"/, "no teal glyph in the field");
  });

  test("a new person: No items yet, the hero, one way on (HOM-16, STATES-7)", () => {
    const html = render(
      <>
        <TodayHeader
          displayName="Riley Park"
          collectionLine={<p>No items yet</p>}
        />
        <NewPersonHero />
      </>,
    );
    const words = text(html);
    assert.match(words, /No items yet/);
    assert.match(words, /Start with one item/);
    assert.match(words, /Snap its label or type it, and it lands here\./);
    assert.match(html, /href="\/tier-lists\/add"/);
    assert.match(html, /href="\/map"/);
    assert.match(words, /Add an item/);
    assert.doesNotMatch(words, /Open camera|Start with a bottle/);
    assert.match(html, /href="\/add\?mode=bottle"/);
    assert.doesNotMatch(words, /\d/, "no count that isn't theirs");
    assert.doesNotMatch(
      words,
      /You(&#x27;|')re at|Favorites/,
      "one call to action",
    );
  });
});

describe("Home's top (Landing home)", () => {
  test("Favorites, Want to try, Top rated: outlined link chips, in the board's order (HOM-4)", () => {
    const html = render(<ShortcutChips />);
    const links = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/g)];
    assert.deepEqual(
      links.map((link) => [link[1], text(link[2] ?? "").trim()]),
      [
        ["/favorites", "Favorites"],
        ["/want-to-try", "Want to try"],
        ["/rankings", "Top rated"],
      ],
    );
    for (const link of links) {
      assert.match(link[0], /border-edge-2/, "3:1 outline");
      assert.match(link[0], /\bh-11\b/, "44 tall");
    }
  });

  test("You're at: the eyebrow over a bar until the browser says where (HOM-3)", () => {
    const html = render(<WhereBlock />);
    assert.match(text(html), /You(&#x27;|')re at/);
    assert.match(html, /data-slot="home-where"/);
  });

  test("To finish is one row; no AI tray, no Waiting on you, whatever the jobs (HOM-5, H5-2)", () => {
    const failed = job({
      id: "MENU_SCAN:s2",
      status: "FAILED",
      subjectId: "s2",
      placeName: "Cork & Barrel",
      failureCode: "BUDGET_EXCEEDED",
      failureReason: "SERVICE_BUDGET",
      finishedAt: "2026-10-09T12:06:00.000Z",
    });
    const html = render(
      <HomeInbox
        initialJobs={[job({ placeName: "Old Mill" }), failed]}
        toFinish={3}
      />,
    );
    const words = text(html);
    assert.match(words, /3 to finish/);
    assert.match(html, /href="\/to-finish"/);
    assert.match(html, /id="waiting"/, "the old /discoveries landing");
    assert.doesNotMatch(
      words,
      /Reading the menu|wasn|Waiting on you|Needs details/,
    );
  });

  test("loading announces once: one role=status in the shell (H5-129)", () => {
    const html = render(<TodayShell />);
    assert.equal(html.match(/role="status"/g)?.length, 1);
    assert.match(html, /Loading home/);
  });

  test("loading draws the greeting's frame, the field, You're at and the doors (STATES-12)", () => {
    const html = render(<TodayShell />);
    const words = text(html);
    assert.match(html, /<h1 class="t-large\b/);
    assert.match(words, /Items, places, lists/);
    assert.match(words, /You(&#x27;|')re at/);
    assert.match(words, /Favorites/);
    assert.match(words, /Want to try/);
    assert.match(words, /Top rated/);
  });
});

describe("ContinueSection", () => {
  const NOW = Date.parse("2026-10-09T12:00:00.000Z");
  const bottle = (id: string, style: string | null, daysOpen: number) => ({
    id,
    cellarId: "c1",
    cellarName: "Home Cellar",
    href: `/cellars/c1/wines/${id}`,
    itemId: `w-${id}`,
    type: "WINE" as const,
    title: `Wine ${id}`,
    name: `Wine ${id}`,
    photoUrl: null,
    placeholder: null,
    plate: { name: `Wine ${id}` },
    openAt: new Date(NOW - daysOpen * 86_400_000 - 60_000).toISOString(),
    emptyAt: null,
    percentageRemaining: 40,
    style,
    form: null,
    styleFields: { style, variety: null, form: null },
    rating: null as number | null,
    favorite: false,
    maker: null,
  });

  test("Open: tiles past their best first, the rest with their level; no Pour in a tile", () => {
    const html = render(
      <ContinueSection
        bottles={[bottle("fresh", "RED", 0), bottle("old", "RED", 9)]}
        total={20}
        serverNow={NOW}
      />,
    );
    const words = text(html);
    assert.match(words, /Open 20/);
    assert.equal(html.match(/data-slot="open-bottle"/g)?.length, 2);
    assert.ok(
      words.indexOf("Wine old") < words.indexOf("Wine fresh"),
      "the furthest past its best leads",
    );
    assert.match(words, /Past its best/);
    assert.match(words, /Open · 40%/);
    assert.doesNotMatch(words, /Pour/, "Pour lives on the bottle card");
    assert.match(html, /href="\/cellars\/c1\/wines\/old"/);
  });

  test("a rated tile under the board's 171 keeps its heart: the score gives way, the stars stay (F-62, W-a-10)", () => {
    const html = render(
      <ContinueSection
        bottles={[{ ...bottle("rated", "RED", 0), rating: 4.5 }]}
        serverNow={NOW}
      />,
    );
    // The tile is the container the foot measures against.
    assert.match(html, /data-slot="cellar-tile" class="[^"]*@container/);
    const foot = /data-slot="cellar-tile-foot"[^>]*>(.*?)<\/div>/s.exec(html);
    assert.ok(foot, "a foot");
    assert.match(foot[1] ?? "", /@max-\[10\.5rem\]:hidden[^>]*>4\.5</);
    assert.match(foot[1] ?? "", /aria-label="Favorite [^"]+"/);
  });

  test("from lg: three tiles a page, paged with ‹ ›; ‹ disabled on the first (Home-desktop home)", () => {
    const html = render(
      <ContinueSection
        bottles={["a", "b", "c", "d", "e"].map((id) => bottle(id, "RED", 0))}
        serverNow={NOW}
      />,
    );
    const tiles = [...html.matchAll(/<li data-slot="open-bottle"[^>]*>/g)];
    assert.equal(tiles.length, 5, "a phone scrolls them all");
    assert.equal(
      tiles.filter((tile) => /\blg:hidden\b/.test(tile[0])).length,
      2,
      "the second page waits",
    );
    assert.match(html, /aria-label="Previous" disabled=""/);
    assert.doesNotMatch(html, /aria-label="Next" disabled/);
    // Three or fewer: no pager.
    const few = render(
      <ContinueSection bottles={[bottle("a", "RED", 0)]} serverNow={NOW} />,
    );
    assert.doesNotMatch(few, /aria-label="(Previous|Next)"/);
  });

  test("no Rate the n and no Drink soon: Home draws no one-tap write (F-34, RA-18(4))", () => {
    const html = render(
      <ContinueSection
        bottles={[bottle("u1", "RED", 6), bottle("u2", null, 1)]}
        serverNow={NOW}
      />,
    );
    const words = text(html);
    assert.doesNotMatch(words, /Rate the|Rate it|Drink soon|Show more/);
    // The tiles' hearts are the only buttons; nothing opens a bottle.
    assert.doesNotMatch(html, /aria-label="Open [^"]*"/);
    for (const label of html.match(/<button[^>]*aria-label="[^"]*"/g) ?? []) {
      assert.match(label, /aria-label="Favorite /, label);
    }
  });

  test("the Open head's See all: every open bottle, or your one cellar's (All-bottles door-home)", () => {
    const hrefOf = (cellarCount?: number) =>
      /<a[^>]*aria-label="See all open items"[^>]*>/
        .exec(
          render(
            <ContinueSection
              bottles={[bottle("a", null, 1)]}
              cellarCount={cellarCount}
              serverNow={NOW}
            />,
          ),
        )?.[0]
        .match(/href="([^"]*)"/)?.[1];
    assert.equal(hrefOf(1), "/cellars/c1/items?open=1");
    // One cellar holds them all, but it is not your only one.
    assert.equal(hrefOf(2), "/cellars/all?open=1");
    assert.equal(hrefOf(undefined), "/cellars/all?open=1");
  });

  test("an Open tile carries the heart, pressed when a favorite (HOM-55)", () => {
    const html = render(
      <ContinueSection
        bottles={[
          { ...bottle("loved", "RED", 1), favorite: true },
          bottle("plain", "RED", 2),
        ]}
        serverNow={NOW}
      />,
    );
    assert.match(html, /aria-pressed="true" aria-label="Favorite Wine loved"/);
    assert.match(html, /aria-pressed="false" aria-label="Favorite Wine plain"/);
  });

  test("nothing open, nothing drawn", () => {
    assert.equal(render(<ContinueSection bottles={[]} serverNow={NOW} />), "");
  });
});

describe("FriendsFeed", () => {
  test("no friends and nothing yet: the invite row alone (HOM-19)", () => {
    const html = render(
      <FriendsFeed
        initialNodes={[]}
        initialCursor={null}
        initialHasMore={false}
        friendCount={0}
        viewerId="v"
      />,
    );
    assert.match(text(html), /Invite a friend/);
    assert.match(text(html), /See what they drink and rank/);
    assert.match(html, /aria-haspopup="dialog"/);
  });

  test("friends with nothing yet: the section stays out of the way", () => {
    const html = render(
      <FriendsFeed
        initialNodes={[]}
        initialCursor={null}
        initialHasMore={false}
        friendCount={3}
        viewerId="v"
      />,
    );
    assert.equal(html, "");
  });

  test("a friend's Made-it log shows a recipe thumb, not a place (H-13)", () => {
    const node = {
      __typename: "ActivityEntry",
      id: "e1",
      kind: "CHECKED_IN",
      occurredAt: new Date().toISOString(),
      rank: null,
      cellarItemId: null,
      user: {
        __typename: "UserProfile",
        id: "u2",
        displayName: "Sam",
        avatarUrl: null,
      },
      item: null,
      place: null,
      review: null,
      tierListItem: null,
      cellar: null,
      checkIn: {
        __typename: "ItemCheckIn",
        id: "k1",
        score: null,
        note: null,
        tags: [],
        companionIds: [],
        place: null,
        companions: { edges: [] },
        recipe: { __typename: "Recipe", id: "r1", name: "Negroni" },
      },
    } as unknown as Parameters<typeof FriendsFeed>[0]["initialNodes"][number];
    const html = render(
      <FriendsFeed
        initialNodes={[node]}
        initialCursor={null}
        initialHasMore={false}
        friendCount={1}
        viewerId="v"
      />,
    );
    assert.match(text(html), /Sam made/);
    assert.match(text(html), /Negroni/);
    assert.match(html, /data-thumb="recipe"/);
    assert.doesNotMatch(html, /data-thumb="place"/);
    // The board's row, in its card, under the whose chips only (L47).
    assert.match(html, /data-slot="activity-row"/);
    assert.match(html, /data-slot="activity-list"/);
    // FRESH-23: a row's own z-index stays inside it, under the page's bar.
    assert.match(
      html,
      /data-slot="activity-row"[^>]*class="[^"]*\bisolate\b|class="[^"]*\bisolate\b[^"]*"[^>]*data-slot="activity-row"/,
    );
    assert.deepEqual(
      [
        ...html.matchAll(
          /aria-pressed="(true|false)"[^>]*>(?:<[^>]+>)*([A-Za-z]+)</g,
        ),
      ].map((m) => `${m[2]}:${m[1]}`),
      ["All:true", "You:false", "Friends:false"],
    );
    assert.doesNotMatch(text(html), /Rated|Ranked|Added/);
    assert.match(text(html), /See all/);
  });

  test("/activity: the whose chips, then the kind chips with no second All (L47)", () => {
    const html = render(
      <ActivityFeed
        initialNodes={[]}
        initialCursor={null}
        initialHasMore={false}
        viewerId="v"
      />,
    );
    assert.deepEqual(
      [
        ...html.matchAll(
          /aria-pressed="(true|false)"[^>]*>(?:<[^>]+>)*([A-Za-z ]+)</g,
        ),
      ].map((m) => `${m[2]}:${m[1]}`),
      [
        "All:true",
        "You:false",
        "Friends:false",
        "Rated:false",
        "Ranked:false",
        "Checked in:false",
        "Added:false",
      ],
    );
    assert.match(text(html), /Nothing here yet/);
  });

  test("/activity?who=you&kind=had opens on You and Had (H5-118)", () => {
    const html = render(
      <ActivityFeed
        initialNodes={[]}
        initialCursor={null}
        initialHasMore={false}
        viewerId="v"
        initialAuthor="You"
        initialChip="Had"
      />,
    );
    const pressed = [
      ...html.matchAll(/aria-pressed="true"[^>]*>(?:<[^>]+>)*([A-Za-z ]+)</g),
    ].map((m) => m[1]);
    assert.deepEqual(pressed, ["You", "Checked in"]);
  });

  test("/activity's bar: Back on its own row, the large title under it; rows' names regular (F-137)", async () => {
    const { AppBar } = await import("@/components/app/AppBar");
    const bar = render(
      <AppBar
        title="Activity"
        parent="/"
        backLabel="Back to Home"
        largeTitle
      />,
    );
    assert.equal(bar.match(/<h1\b/g)?.length, 1);
    assert.match(
      bar,
      /aria-label="Back to Home"[\s\S]*<\/div><h1 data-slot="app-bar-large-title" class="t-large\b[^"]*">Activity<\/h1><\/header>/,
    );
    const { ActivityRow } = await import("@/components/app/parts/ActivityItem");
    const row = render(
      <ActivityRow thumb={null} eyebrow="Sam checked in" title="Orval" />,
    );
    assert.match(row, /data-slot="activity-title" class="t-body\b/);
    assert.doesNotMatch(row, /t-head/);
  });

  test("the loading and failed frames Home composes (feed-loading, feed-error)", () => {
    assert.match(render(<ActivityLoading />), /aria-label="Loading activity"/);
    const failed = text(render(<ActivityLoadError />));
    assert.match(failed, /Couldn.{1,6}t load activity/);
    assert.match(failed, /Try again/);
  });

  test("Home shows six rows, then See all; no Show more (HOM-67)", () => {
    const nodes = Array.from({ length: 9 }, (_, n) => ({
      __typename: "ActivityEntry",
      id: `e${n}`,
      kind: "REVIEWED",
      occurredAt: new Date(Date.now() - n * 60_000).toISOString(),
      rank: null,
      cellarItemId: null,
      user: {
        __typename: "UserProfile",
        id: "u2",
        displayName: "Sam",
        avatarUrl: null,
      },
      item: {
        __typename: "Beer",
        id: `i${n}`,
        type: "BEER",
        name: `Beer ${n}`,
        isWantToTry: false,
        images: { edges: [] },
      },
      place: null,
      review: { __typename: "ItemReview", id: `r${n}`, score: 4, text: null },
      tierListItem: null,
      cellar: null,
      checkIn: null,
    })) as unknown as Parameters<typeof FriendsFeed>[0]["initialNodes"];
    const html = render(
      <FriendsFeed
        initialNodes={nodes}
        initialCursor="c"
        initialHasMore
        friendCount={2}
        viewerId="v"
      />,
    );
    assert.equal([...html.matchAll(/data-slot="activity-row"/g)].length, 6);
    assert.doesNotMatch(text(html), /Show more/);
    // A friend's single row ends in the bookmark, 44 square (A11Y-4).
    assert.match(html, /aria-label="Want to try Beer 0"/);
  });

  test("no All / You / Friends chips for someone with no friends (FI1-12)", () => {
    const nodes = [
      {
        __typename: "ActivityEntry",
        id: "e0",
        kind: "REVIEWED",
        occurredAt: new Date().toISOString(),
        rank: null,
        cellarItemId: null,
        user: {
          __typename: "UserProfile",
          id: "v",
          displayName: "Me",
          avatarUrl: null,
        },
        item: {
          __typename: "Beer",
          id: "i0",
          type: "BEER",
          name: "Beer 0",
          isWantToTry: false,
          images: { edges: [] },
        },
        place: null,
        review: { __typename: "ItemReview", id: "r0", score: 4, text: null },
        tierListItem: null,
        cellar: null,
        checkIn: null,
      },
    ] as unknown as Parameters<typeof FriendsFeed>[0]["initialNodes"];
    const feed = (friendCount: number | null) =>
      render(
        <FriendsFeed
          initialNodes={nodes}
          initialCursor={null}
          initialHasMore={false}
          friendCount={friendCount}
          viewerId="v"
        />,
      );
    const alone = feed(0);
    assert.doesNotMatch(alone, /Whose activity/);
    assert.match(alone, /data-slot="activity-row"/);
    assert.match(alone, /data-slot="invite-row"/);
    assert.match(feed(2), /Whose activity/);
    assert.match(
      feed(null),
      /Whose activity/,
      "an unread count claims nothing",
    );
  });
});

describe("NearbySection (D14)", () => {
  test("not asked yet: our one line first, then the browser's prompt on a tap", () => {
    geo = { ...geo, permission: "prompt", requested: false, dismissed: false };
    const words = text(render(<NearbySection />));
    assert.match(words, new RegExp(HOME_LOCATION_COPY));
    assert.match(words, /Use my location/);
    assert.match(words, /Not now/);
  });

  test("near: kind chips with counts, six rows in one card, Show more (HOM-65)", () => {
    geo = { ...geo, permission: "granted", error: null, location: null };
    const kinds = ["coffee_shop", "bar", "coffee_shop", "pub"];
    const places = Array.from({ length: 8 }, (_, n) => ({
      id: `p${n}`,
      name: `Place ${n}`,
      primaryCategory: kinds[n % kinds.length] ?? "",
      coordinates: [-89.4 + n * 0.01, 43.07] as [number, number],
      distanceMeters: 100 * (n + 1),
      photoUrl: null,
      rating: null,
      priceLevel: null,
      openingHours: null,
      rank: null,
      band: null,
    }));
    const html = render(
      <NearbySection
        initialPlaces={places}
        cachedLocation={
          { latitude: 43.0, longitude: -89.0 } as Parameters<
            typeof NearbySection
          >[0]["cachedLocation"]
        }
      />,
    );
    const words = text(html);
    assert.match(words, /Near you/);
    assert.match(words, /All 8/);
    assert.match(words, /Coffee Shop 4/i);
    assert.equal([...html.matchAll(/data-slot="near-row"/g)].length, 6);
    assert.match(html, /href="\/places\/p0"/);
    assert.match(words, /Show more/);
  });

  test("a ranked place draws its rank tile and band; the rest say Not ranked (H5-29)", () => {
    geo = { ...geo, permission: "granted", error: null, location: null };
    const place = (n: number, rank: number | null, band: 4 | null) => ({
      id: `p${n}`,
      name: `Place ${n}`,
      primaryCategory: "bar",
      coordinates: [-89.4 + n * 0.01, 43.07] as [number, number],
      distanceMeters: 100 * (n + 1),
      photoUrl: null,
      rating: null,
      priceLevel: null,
      openingHours: null,
      rank,
      band,
    });
    const html = render(
      <NearbySection
        initialPlaces={[place(0, 12, 4), place(1, null, null)]}
        cachedLocation={
          { latitude: 43.0, longitude: -89.0 } as Parameters<
            typeof NearbySection
          >[0]["cachedLocation"]
        }
      />,
    );
    const tiles = [...html.matchAll(/data-slot="rank-tile"[^>]*>/g)];
    assert.equal(tiles.length, 1);
    assert.match(tiles[0]?.[0] ?? "", /data-band="4"/);
    const words = text(html);
    assert.match(words, /#12/);
    assert.match(words, /Bar · 100 m · Very good/);
    assert.match(words, /Bar · 200 m · Not ranked/);
    assert.match(
      html,
      /aria-label="Number 12, Place 0, Bar, 100\sm, Very good"/,
    );
  });

  test("at a place: Near draws in the at-place slot only, without the place you are at (F-182)", () => {
    geo = { ...geo, permission: "granted", error: null, location: null };
    const place = (n: number) => ({
      id: `p${n}`,
      name: `Place ${n}`,
      primaryCategory: "bar",
      // Place 0 is where you stand; the rest are 1 km apart eastward.
      coordinates: [-89.0 + n * 0.0125, 43.0] as [number, number],
      distanceMeters: n * 1000,
      photoUrl: null,
      rating: null,
      priceLevel: null,
      openingHours: null,
      rank: null,
      band: null,
    });
    const props = {
      initialPlaces: [place(0), place(1), place(2)],
      cachedLocation: { latitude: 43.0, longitude: -89.0 } as Parameters<
        typeof NearbySection
      >[0]["cachedLocation"],
    };
    const top = render(<NearbySection {...props} slot="at-place" />);
    const words = text(top);
    assert.match(words, /Near Place 0/);
    assert.doesNotMatch(top, /href="\/places\/p0"/);
    assert.equal([...top.matchAll(/data-slot="near-row"/g)].length, 2);
    assert.equal(render(<NearbySection {...props} slot="after-open" />), "");
  });

  test("Near reads no more than nearbyPlaces allows (H5-134, FI1-1)", async () => {
    // The API refuses `limit` over NEARBY_MAX_LIMIT (20) with VALIDATION:
    // a read over it failed every time and Near never drew.
    const { NEAR_READ } = await import("./NearbySection");
    assert.ok(NEAR_READ >= 1 && NEAR_READ <= 20, `NEAR_READ ${NEAR_READ}`);
  });

  test("offline with nothing read: Near keeps one row, Couldn't load places, Try again (F-37)", async () => {
    const { createRequest, ssrExchange } = await import("urql");
    const { HomeNearbyPlacesQuery } = await import("./queries");
    const { NEAR_READ } = await import("./NearbySection");
    // The browser's read failed for want of a connection: urql's restore
    // path hands the hook that failure on its first render.
    const { key } = createRequest(HomeNearbyPlacesQuery, {
      location: { lat: 43.0, lng: -89.0 },
      categories: null,
      limit: NEAR_READ,
      first: NEAR_READ,
    });
    const failing = new Client({
      url: "http://test.invalid/graphql",
      exchanges: [
        ssrExchange({
          isClient: true,
          initialState: {
            [key]: {
              hasNext: false,
              error: { graphQLErrors: [], networkError: "offline" },
            },
          },
        }),
      ],
    });
    geo = { ...geo, permission: "granted", error: null, location: null };
    const html = stripStyleBlocks(
      renderToStaticMarkup(
        <Provider value={failing}>
          <NearbySection
            cachedLocation={
              { latitude: 43.0, longitude: -89.0 } as Parameters<
                typeof NearbySection
              >[0]["cachedLocation"]
            }
          />
        </Provider>,
      ),
    );
    assert.match(html, /data-slot="load-error-row"/);
    assert.match(text(html), /Couldn(&#x27;|.)t load places/);
    assert.match(text(html), /Try again/);
    // A read that answered with no places still draws nothing.
    geo = { ...geo, permission: "granted", error: null, location: null };
    assert.equal(
      render(
        <NearbySection
          initialPlaces={[]}
          cachedLocation={
            { latitude: 43.0, longitude: -89.0 } as Parameters<
              typeof NearbySection
            >[0]["cachedLocation"]
          }
        />,
      ),
      "",
    );
  });

  test("refused: nothing", () => {
    geo = { ...geo, permission: "denied", error: "denied" };
    assert.equal(render(<NearbySection />), "");
  });
});

/**
 * L41, W-1, FI-2: Me is reachable on a phone. Every tab root closes its
 * header with the avatar, a link to /me hidden from `md` (the rail has Me).
 */
describe("Home-desktop (homea: DSA-6, DSA-14, DSA-17, WALK-34)", () => {
  test("two columns from lg, 720 and 520; Friends is no column of its own (DSA-6)", () => {
    const html = render(
      <HomeColumns
        left={
          <>
            <HomeSlot at="chips">chips</HomeSlot>
            <HomeSlot at="activity">activity</HomeSlot>
          </>
        }
        right={
          <>
            <HomeSlot at="where">where</HomeSlot>
            <HomeSlot at="open">open</HomeSlot>
          </>
        }
      />,
    );
    assert.match(html, /lg:grid-cols-\[minmax\(0,720fr\)_minmax\(0,520fr\)\]/);
    assert.doesNotMatch(html, /aria-label="Friends"/);
    // Source order is the desktop's: main column, then the right one.
    assert.ok(html.indexOf("activity") < html.indexOf("where"));
    // A phone keeps Landing's order: You're at first, Activity last.
    assert.match(html, /data-slot="home-slot-where" class="[^"]*\border-1\b/);
    assert.match(
      html,
      /data-slot="home-slot-activity" class="[^"]*\border-9\b/,
    );
    assert.match(html, /data-slot="home-main" class="contents lg:flex/);
  });

  test("Drink tonight sits under You're at, before the doors, and holds back what is under it until it is known (T3)", () => {
    const html = render(
      <HomeColumns
        left={<HomeSlot at="chips">chips</HomeSlot>}
        right={
          <>
            <HomeSlot at="tonight">
              <DrinkTonightPending />
            </HomeSlot>
            <HomeSlot at="open">open</HomeSlot>
          </>
        }
      />,
    );
    const slot = (at: string) =>
      new RegExp(`data-slot="home-slot-${at}" class="([^"]*)"`)
        .exec(html)?.[1]
        ?.split(" ") ?? [];
    assert.ok(slot("tonight").includes("order-2"));
    assert.ok(slot("chips").includes("order-3"));
    // The server draws no skeleton: there may be no row.
    assert.match(html, /<span hidden="" data-tonight-pending="true"><\/span>/);
    assert.ok(
      slot("chips").includes(
        "max-lg:group-has-[[data-tonight-pending]]/home:hidden!",
      ),
    );
    assert.ok(
      slot("open").includes("group-has-[[data-tonight-pending]]/home:hidden!"),
    );
    assert.ok(!slot("where").some((name) => name.includes("tonight")));
  });

  test("the count is a door to all your bottles, 36 drawn and 44 to tap", () => {
    const html = render(
      <CountDoor href="/cellars/all" inline={false}>
        225 bottles
      </CountDoor>,
    );
    assert.match(html, /href="\/cellars\/all"/);
    assert.match(html, /\bh-9\b/);
    assert.match(html, /after:-inset-1\.5/);
    assert.equal(text(html).trim(), "225 bottles");
  });

  test("at a bar the right column keeps Open, under Near <bar> (HOME-22, L14)", () => {
    const html = render(
      <HomeColumns
        left={<HomeSlot at="chips">chips</HomeSlot>}
        right={
          <>
            <HomeSlot at="nearAtPlace">
              <section data-near-slot="at-place">near</section>
            </HomeSlot>
            <HomeSlot at="open">open</HomeSlot>
          </>
        }
      />,
    );
    const side = /data-slot="home-side" class="([^"]*)"/.exec(html)?.[1] ?? "";
    assert.doesNotMatch(side, /hidden/);
    assert.ok(
      html.indexOf("home-slot-nearAtPlace") < html.indexOf("home-slot-open"),
    );
  });

  test("the header is the shell's from md: the phone header and its pill are md:hidden (WALK-34, L4)", () => {
    const html = render(<TodayHeader displayName="Riley Park" />);
    assert.match(html, /<header class="[^"]*\bmd:hidden\b/);
    assert.doesNotMatch(html, /md:w-80/, "no 320 search pill in the page");
  });

  test("first run from lg: drop a photo here, and Add an item with its glyph (DSA-17)", () => {
    const html = render(<NewPersonHero />);
    assert.match(
      html,
      /class="hidden lg:inline">Snap its label, type it, or drop a photo here\.</,
    );
    assert.match(
      html,
      /class="lg:hidden">Snap its label or type it, and it lands here\.</,
    );
    assert.match(html, /<svg[^>]*aria-hidden="true"[^>]*>[\s\S]*Add an item/);
  });

  test("loading from lg: both columns, the doors as bars, and Near's rows (home-loading)", () => {
    const html = render(<TodayShell />);
    assert.match(html, /data-slot="home-columns"/);
    assert.match(
      html,
      /data-slot="home-slot-nearAfterOpen" class="[^"]*\bhidden lg:flex\b/,
    );
    assert.match(text(html), /Near/);
  });

  test("Y is Home's key", async () => {
    const { HOME_WHERE_KEYS } =
      await import("@/app/(authenticated)/(home)/WhereBlock");
    assert.deepEqual(HOME_WHERE_KEYS.rows, [
      { keys: "Y", does: "Where you are" },
    ]);
  });
});

describe("Me on every phone tab root", () => {
  const meLinks = (html: string) =>
    [...html.matchAll(/<a\b[^>]*href="\/me"[^>]*>/g)].map((m) => m[0]);
  const emptySeed = {
    page: { rows: [], endCursor: null, hasNextPage: false, totalCount: 0 },
    failure: null,
  };
  const sections = { MINE: emptySeed, FRIENDS: emptySeed, DISCOVER: emptySeed };

  test("Home, Cellars, Lists and the map each draw one avatar link to /me", async () => {
    const { Cellars } = await import("../cellar/Cellars");
    const { TierListsPage } = await import("../tier-list/TierListsPage");
    const { MapSearchRow } = await import("../map/core/MapSearchRow");
    const searchRow = (variant: "phone" | "desktop") => (
      <MapSearchRow
        search=""
        resetKey={0}
        searching={false}
        onSearch={() => {}}
        globalSearch
        onGlobalSearchChange={() => {}}
        theme="light"
        onThemeChange={() => {}}
        onAddPlace={() => {}}
        variant={variant}
      />
    );
    const roots = {
      home: render(<TodayHeader displayName="Riley Park" />),
      cellars: render(<Cellars userId="me" sections={sections as never} />),
      lists: render(<TierListsPage sections={sections as never} />),
      // PLC-5: the map's phone drawer is its header; Me ends its search row.
      map: render(searchRow("phone")),
    };
    for (const [root, html] of Object.entries(roots)) {
      const links = meLinks(html);
      assert.equal(links.length, 1, root);
      assert.match(links[0] ?? "", /data-slot="me-avatar"/, root);
      assert.match(links[0] ?? "", /aria-label="Me"/, root);
      // The map's row is phone-only by its variant, not by a class.
      if (root !== "map") assert.match(links[0] ?? "", /\bmd:hidden\b/, root);
    }
    // From md the rail has Me: the desktop search row draws none.
    assert.equal(meLinks(render(searchRow("desktop"))).length, 0);
  });
});

/** W-2, FI-3: /me is a pushed page on a phone, with Back to Home cold. */
describe("/me on a phone", () => {
  test("draws Back, phone only", async () => {
    const { MeBack } = await import("@/app/(authenticated)/me/MeBack");
    const html = render(<MeBack />);
    assert.match(html, /aria-label="Back"/);
    assert.match(html, /data-slot="app-bar"[^>]*class="[^"]*\bmd:hidden\b/);
  });
});

/** FI-7, FI-8: the tab bar as kit-rules draws it (Q-16). */
describe("the phone tab bar", () => {
  test("the lit tab's sel pill has an inset ink ring and a bold label", async () => {
    const { TabBar } = await import("../app/TabBar");
    const html = render(<TabBar />);
    const lit = html.match(/<a\b[^>]*aria-current="page"[^>]*>[\s\S]*?<\/a>/);
    assert.ok(lit, "a lit tab");
    assert.match(lit[0], /href="\/"/, "Home on /");
    assert.match(lit[0], /class="[^"]*\bfont-bold\b/);
    const pill = lit[0].match(/data-slot="tab-pill"[^>]*class="([^"]*)"/);
    for (const c of ["bg-sel", "ring-1", "ring-ink", "ring-inset"]) {
      assert.ok(pill?.[1]?.split(" ").includes(c), c);
    }
    const pills = [
      ...html.matchAll(/data-slot="tab-pill"[^>]*class="([^"]*)"/g),
    ];
    assert.equal(pills.length, 4);
    assert.equal(pills.filter((m) => m[1]?.includes("ring-ink")).length, 1);
  });

  test("Cellars draws the kit's shelves glyph", async () => {
    const { TabBar } = await import("../app/TabBar");
    const html = render(<TabBar />);
    const cellars = html.match(/<a\b[^>]*href="\/cellars"[^>]*>[\s\S]*?<\/a>/);
    assert.match(cellars?.[0] ?? "", /M4 9h16M4 15h16M4 21h16/);
    assert.doesNotMatch(cellars?.[0] ?? "", /lucide-warehouse/);
  });
});
