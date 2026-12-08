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
const { TodayHeader } = await import("./TodayHeader");
const { NewPersonHero } = await import("./HomeLayout");
const { seenHash } = await import("./seen-cookie");
const { seenKeyOf } = await import("./inbox");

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
  test("one h1, and a search field that opens the sheet", () => {
    const html = render(<TodayHeader displayName="Riley Park" />);
    assert.equal(html.match(/<h1\b/g)?.length, 1);
    assert.match(html, /href="\/search"/);
    assert.match(html, /aria-label="Search bottles, places and recipes"/);
    const words = text(html);
    assert.match(words, /Bottles, places, lists/);
    assert.match(words, /Scan/);
    assert.match(words, /Photo/);
  });

  test("a new person: the hero, one way on, and no number anywhere", () => {
    const html = render(
      <>
        <TodayHeader displayName="Riley Park" collectionLine={null} />
        <NewPersonHero />
      </>,
    );
    const words = text(html);
    assert.match(words, /Start with a bottle/);
    assert.match(words, /Snap its label to add it/);
    assert.match(html, /href="\/add\?mode=bottle"/);
    assert.doesNotMatch(words, /\d/, "no count that isn't theirs");
  });
});

describe("HomeInbox", () => {
  const draft = job({
    id: "LABEL_READ:o1",
    kind: "LABEL_READ",
    status: "READY",
    subjectId: "o1",
    itemType: "WINE",
    finishedAt: "2026-10-09T12:05:00.000Z",
  });
  const failed = job({
    id: "MENU_SCAN:s2",
    status: "FAILED",
    subjectId: "s2",
    placeName: "Cork & Barrel",
    failureCode: "BUDGET_EXCEEDED",
    failureReason: "SERVICE_BUDGET",
    finishedAt: "2026-10-09T12:06:00.000Z",
  });

  test("the tray shows running work in words and a failure in N07's", () => {
    const html = render(
      <HomeInbox
        initialJobs={[job({ placeName: "Old Mill" }), failed]}
        suggestions={[]}
        requests={[]}
        initialSeen={[]}
      />,
    );
    const words = text(html);
    assert.match(words, /Reading the menu at Old Mill/);
    assert.match(words, /The menu at Cork &amp; Barrel wasn(&#x27;|')t read/);
    assert.match(words, /AI features are paused for now/);
    assert.match(html, /data-tone="warning"/, "a budget is calm, not red");
  });

  test("failed list insights are one quiet row, not one per list (F-32)", () => {
    const insights = ["t1", "t2", "t3", "t4"].map((id, index) =>
      job({
        id: `TIER_LIST_INSIGHTS:${id}`,
        kind: "TIER_LIST_INSIGHTS",
        status: "FAILED",
        subjectId: id,
        tierListName: `List ${id}`,
        failureCode: "UNAVAILABLE",
        finishedAt: `2026-10-09T12:0${index}:00.000Z`,
      }),
    );
    const html = render(
      <HomeInbox
        initialJobs={[...insights, job({ placeName: "Old Mill" })]}
        suggestions={[]}
        requests={[]}
        initialSeen={[]}
      />,
    );
    const words = text(html);
    assert.equal(words.match(/No insights for/g)?.length, 1);
    assert.match(words, /No insights for 4 lists yet/);
    assert.match(
      words,
      /Reading the menu at Old Mill/,
      "the running read still shows",
    );
    assert.doesNotMatch(words, /\d more/, "two rows: nothing folded away");
    assert.match(html, /aria-label="Dismiss: No insights for 4 lists yet"/);
  });

  test("Waiting on you: matches, a draft and a request, each deep-linked", () => {
    const html = render(
      <HomeInbox
        initialJobs={[draft]}
        suggestions={[
          {
            id: "m1",
            menuScanId: "s9",
            accepted: null,
            rejected: null,
            menuItemName: "Negroni",
            createdAt: null,
            place: { id: "p1", name: "Cork & Barrel" },
          },
        ]}
        requests={[
          {
            id: "f1",
            status: "PENDING",
            user: { id: "u1", displayName: "Test Two", avatarUrl: null },
          },
        ]}
        initialSeen={[]}
      />,
    );
    const words = text(html);
    assert.match(html, /id="waiting"/);
    assert.match(words, /Waiting on you/);
    assert.match(words, /1 menu match to confirm/);
    assert.match(html, /href="\/map\/scans\/s9"/);
    assert.match(words, /Your wine draft is ready to check/);
    assert.match(html, /href="\/add\?draft=o1&amp;type=WINE"/);
    assert.match(words, /Test Two wants to be friends/);
    assert.match(words, /Accept/);
  });

  test("a result seen in this browser (the cookie) is not drawn at all", () => {
    const html = render(
      <HomeInbox
        initialJobs={[draft]}
        suggestions={[]}
        requests={[]}
        initialSeen={[seenHash(seenKeyOf(draft))]}
      />,
    );
    assert.doesNotMatch(text(html), /draft is ready/);
    assert.doesNotMatch(text(html), /Waiting on you/);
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

  test("Rate the n counts the open bottles without the owner's rating, and goes to the first", () => {
    const html = render(
      <ContinueSection
        bottles={[
          { ...bottle("rated", null, 1), rating: 4 },
          bottle("u1", null, 1),
          bottle("u2", null, 1),
        ]}
        serverNow={NOW}
      />,
    );
    assert.match(text(html), /Rate the 2/);
    assert.match(
      html,
      /href="\/cellars\/c1\/wines\/u1"[^>]*>[\s\S]*?Rate the 2/,
    );
    const none = render(
      <ContinueSection
        bottles={[{ ...bottle("rated", null, 1), rating: 4 }]}
        serverNow={NOW}
      />,
    );
    assert.doesNotMatch(text(none), /Rate the/);
  });

  test("Drink soon: sealed rows only, each with a 44 Open, four then Show more", () => {
    const sealedRow = (id: string) => ({
      id,
      cellarId: "c1",
      href: `/cellars/c1/beers/${id}`,
      type: "BEER" as const,
      title: `Hazy ${id}`,
      name: `Hazy ${id}`,
      photoUrl: null,
      placeholder: null,
      past: true,
      line: "Sealed · ended Jan 2026",
      typical: "Typical for IPA",
    });
    const html = render(
      <ContinueSection
        bottles={[bottle("a", "RED", 6)]}
        sealed={["s1", "s2", "s3", "s4", "s5"].map(sealedRow)}
        serverNow={NOW}
      />,
    );
    const words = text(html);
    assert.match(words, /Drink soon 5/, "the rows Show more reaches");
    assert.match(words, /Sealed · ended Jan 2026/);
    assert.match(words, /Typical for IPA/);
    assert.equal(html.match(/data-kind="drink-soon-sealed"/g)?.length, 4);
    assert.match(words, /Show more · 1/);
    const open = html.match(/<button[^>]*aria-label="Open Hazy s1"[^>]*>/)?.[0];
    assert.ok(open !== undefined);
    assert.match(open, /h-11/, "Open is 44 tall (KIT § 2 buttons)");
    // The opened bottle is in the rail, never a Drink soon row.
    assert.doesNotMatch(html, /aria-label="Open Wine a"/);

    // Nothing open: no rail, but the sealed rows still draw.
    const only = render(
      <ContinueSection
        bottles={[]}
        sealed={[sealedRow("s1")]}
        serverNow={NOW}
      />,
    );
    assert.doesNotMatch(
      html.length > 0 ? text(only) : "",
      /Past its best|Rate the/,
    );
    assert.match(text(only), /Drink soon/);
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
    assert.match(
      html,
      /aria-pressed="true" aria-label="Remove Wine loved from favorites"/,
    );
    assert.match(
      html,
      /aria-pressed="false" aria-label="Add Wine plain to favorites"/,
    );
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
          /aria-pressed="(true|false)"[^>]*>(?:<[^>]+>)*([A-Za-z]+)</g,
        ),
      ].map((m) => `${m[2]}:${m[1]}`),
      [
        "All:true",
        "You:false",
        "Friends:false",
        "Rated:false",
        "Ranked:false",
        "Had:false",
        "Added:false",
      ],
    );
    assert.match(text(html), /Nothing here yet/);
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

  test("refused: nothing", () => {
    geo = { ...geo, permission: "denied", error: "denied" };
    assert.equal(render(<NearbySection />), "");
  });
});

/**
 * L41, W-1, FI-2: Me is reachable on a phone. Every tab root closes its
 * header with the avatar, a link to /me hidden from `md` (the rail has Me).
 */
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
    const { MapMeAvatar } = await import(
      "@/app/(authenticated)/map/(canvas)/MapMeAvatar"
    );
    const roots = {
      home: render(<TodayHeader displayName="Riley Park" />),
      cellars: render(<Cellars userId="me" sections={sections as never} />),
      lists: render(<TierListsPage sections={sections as never} />),
      map: render(<MapMeAvatar />),
    };
    for (const [root, html] of Object.entries(roots)) {
      const links = meLinks(html);
      assert.equal(links.length, 1, root);
      assert.match(links[0] ?? "", /data-slot="me-avatar"/, root);
      assert.match(links[0] ?? "", /aria-label="Me"/, root);
      assert.match(links[0] ?? "", /\bmd:hidden\b/, root);
    }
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
