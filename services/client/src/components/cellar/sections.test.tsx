/**
 * X11 / D2: `/cellars` and `/tier-lists` in three sections — Yours, From
 * friends, Discover — with the Cellar tab's Cellars · Bar segments (D1) and
 * the first-run states (N15). Server-rendered, the way the first paint is.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";
import { stripStyleBlocks } from "@/test-support/markup";

mock.module("next/image", () => ({
  default: (props: { alt: string }) => (
    <span data-next-image="art" data-alt={props.alt} />
  ),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, back: () => {} }),
  usePathname: () => "/cellars",
  useSearchParams: () => new URLSearchParams(),
}));

const { Cellars, uniqueCellarCards } = await import("./Cellars");
const { sectionPageSize } = await import("../cellar-api/pagination");
const { CellarSegments, CELLAR_SEGMENTS } = await import("./CellarSegments");
const { TierListsPage } = await import("../tier-list/TierListsPage");
const { textOf } = await import("@/test-support/markup");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
const render = (node: ReactNode) =>
  stripStyleBlocks(
    renderToStaticMarkup(<Provider value={client}>{node}</Provider>),
  );

const person = (id: string, name: string) => ({
  __typename: "UserProfile",
  id,
  displayName: name,
  avatarUrl: null,
});

const cellarEdge = (id: string, name: string, ownerId: string) => ({
  cursor: id,
  node: {
    __typename: "Cellar",
    id,
    name,
    createdById: ownerId,
    coOwnerIds: [],
    createdBy: person(ownerId, ownerId),
    coOwners: { edges: [] },
    itemCounts: {
      __typename: "ItemTypeCounts",
      beer: 0,
      wine: 2,
      spirit: 0,
      coffee: 0,
      sake: 0,
      tea: 0,
      total: 2,
    },
  },
});

const seed = (edges: ReturnType<typeof cellarEdge>[], hasNextPage = false) => ({
  page: {
    rows: edges as never[],
    endCursor: edges.at(-1)?.cursor ?? null,
    hasNextPage,
    totalCount: edges.length + (hasNextPage ? 10 : 0),
  },
  failure: null,
});

const sectionTitles = (html: string) =>
  [...html.matchAll(/<h2\b[^>]*>([^<]*)<\/h2>/g)].map((m) => m[1]);

describe("/cellars sections", () => {
  test("Your cellars, From friends and Discover, in that order, each with its own cards", () => {
    const html = render(
      <Cellars
        userId="me"
        sections={{
          MINE: seed([cellarEdge("c1", "Home Cellar", "me")]),
          FRIENDS: seed([cellarEdge("c2", "Weekend Wines", "friend")]),
          DISCOVER: seed([cellarEdge("c3", "A stranger's", "stranger")], true),
        }}
      />,
    );
    // F-78 (FR-3): the board's "Your cellars", not "Yours".
    assert.deepEqual(sectionTitles(html), [
      "Your cellars",
      "From friends",
      "Discover",
    ]);
    const yours = html.slice(
      html.indexOf('data-section="MINE"'),
      html.indexOf('data-section="FRIENDS"'),
    );
    assert.match(textOf(yours), /Home Cellar/);
    // A stranger's cellar is never among yours.
    assert.doesNotMatch(textOf(yours), /A stranger's/);
    // Discover has more: one "Show more", for that section only.
    assert.equal(html.match(/Show more/g)?.length, 1);
    assert.match(textOf(html), /Show more\s+in Discover/);
  });

  test("first run: Yours says so with one action; empty friends and discover are not drawn", () => {
    const html = render(
      <Cellars
        userId="me"
        sections={{ MINE: seed([]), FRIENDS: seed([]), DISCOVER: seed([]) }}
      />,
    );
    assert.deepEqual(sectionTitles(html), ["Your cellars"]);
    // Cellars-Shelves `empty` (L3-19): one head, one solid action.
    assert.match(textOf(html), /No cellar yet/);
    assert.equal(html.match(/aria-haspopup="dialog"/g)?.length, 2);
  });

  test("Discover pages are short; Yours a screenful", () => {
    assert.ok(sectionPageSize("DISCOVER") < sectionPageSize("MINE"));
  });

  test("a cellar seen on two pages is shown once", () => {
    const edge = cellarEdge("c1", "Home Cellar", "me");
    assert.equal(uniqueCellarCards([edge, edge] as never).length, 1);
  });
});

describe("Cellars · Bar (D1)", () => {
  test("two links, the current one marked; Bar is recipes", () => {
    const html = render(<CellarSegments current="bar" />);
    assert.match(html, /<nav\b[^>]*aria-label="Cellars or Recipes"/);
    assert.deepEqual(
      CELLAR_SEGMENTS.map((s) => `${s.label} -> ${s.href}`),
      ["Cellars -> /cellars", "Recipes -> /recipes"],
    );
    assert.match(
      html,
      /href="\/recipes"[^>]*aria-current="page"|aria-current="page"[^>]*href="\/recipes"/,
    );
    assert.equal(html.match(/aria-current="page"/g)?.length, 1);
  });

  test("/cellars carries them, Cellars current", () => {
    const html = render(
      <Cellars
        userId="me"
        sections={{ MINE: seed([]), FRIENDS: seed([]), DISCOVER: seed([]) }}
      />,
    );
    assert.match(
      html,
      /href="\/cellars"[^>]*aria-current="page"|aria-current="page"[^>]*href="\/cellars"/,
    );
  });
});

const listSeed = (
  rows: { id: string; name: string; createdById: string }[],
) => ({
  page: {
    rows: rows.map((row) => ({
      __typename: "TierList",
      privacy: "PUBLIC",
      listType: "place",
      itemCount: 3,
      contentUpdatedAt: "2026-10-01T00:00:00.000Z",
      createdBy: {
        id: row.createdById,
        displayName: row.createdById,
        avatarUrl: null,
      },
      top: { edges: [] },
      bandCounts: [0, 0, 0, 0, 0, 0],
      ...row,
    })) as never[],
    endCursor: null,
    hasNextPage: false,
    totalCount: rows.length,
  },
  failure: null,
});

describe("/tier-lists sections", () => {
  test("an empty Yours is the empty state under the pins; strangers' lists sit under Discover", () => {
    const html = render(
      <TierListsPage
        sections={{
          MINE: listSeed([]),
          FRIENDS: listSeed([]),
          DISCOVER: listSeed([
            { id: "t9", name: "Madison drinking spots", createdById: "Test" },
          ]),
        }}
      />,
    );
    // LST-56: no "Yours" heading over nothing, "No lists yet" (not "Nothing
    // ranked yet"), and New list both in the header and as the solid.
    assert.deepEqual(sectionTitles(html), ["Discover"]);
    assert.match(textOf(html), /No lists yet/);
    assert.doesNotMatch(textOf(html), /Nothing ranked yet/);
    assert.equal(html.match(/>New list</g)?.length, 2);
    // STATES-6: the pins stay on a first run, without counts.
    const pins = html.slice(
      html.indexOf('data-slot="list-pins"'),
      html.indexOf("</nav>"),
    );
    assert.match(textOf(pins), /Top rated\s*Favorites\s*Want to try/);
    const discover = html.slice(html.indexOf('data-section="DISCOVER"'));
    assert.match(textOf(discover), /Madison drinking spots/);
    assert.match(textOf(discover), /Test · 3 places/);
  });

  test("the pins lead the index, each linking to its page with its count (LST-48)", () => {
    const html = render(
      <TierListsPage
        sections={{
          MINE: listSeed([{ id: "t1", name: "Mine", createdById: "me" }]),
          FRIENDS: listSeed([]),
          DISCOVER: listSeed([]),
        }}
        pins={{ topRated: 12, favorites: 0, wantToTry: null }}
      />,
    );
    const pinsAt = html.indexOf('data-slot="list-pins"');
    assert.ok(pinsAt > 0 && pinsAt < html.indexOf('data-section="MINE"'));
    const pins = html.slice(pinsAt, html.indexOf("</nav>"));
    for (const href of ["/rankings", "/favorites", "/want-to-try"]) {
      assert.match(pins, new RegExp(`href="${href}"`));
    }
    // A count shows only when there is one: 0 and unread are left off.
    assert.match(textOf(pins), /Top rated\s*12\s*Favorites\s*Want to try/);
  });
});

describe("/cellars cards (lot-cellars-shelves-01)", () => {
  const withExtras = (
    edge: ReturnType<typeof cellarEdge>,
    open: number,
    names: string[],
  ) => ({
    ...edge,
    node: {
      ...edge.node,
      open: { bottleCount: open },
      recent: {
        edges: names.map((name, i) => ({
          node: {
            __typename: "CellarItemGroup",
            count: 1,
            openCount: 0,
            match: null,
            lead: {
              __typename: "CellarItem",
              id: `${edge.node.id}-b${i}`,
              type: "WINE",
              openAt: null,
              emptyAt: null,
              percentageRemaining: 100,
              createdAt: null,
              item: { __typename: "Item", id: `w${i}`, type: "WINE", name },
            },
          },
        })),
      },
    },
  });

  test("yours: the count line and the kind, no Edit (CEL-5); a friend's: whose it is", () => {
    const html = render(
      <Cellars
        userId="me"
        sections={{
          MINE: seed([withExtras(cellarEdge("c1", "Home", "me"), 1, [])]),
          FRIENDS: seed([
            withExtras(cellarEdge("c2", "Lake House", "Test Two"), 0, []),
          ]),
          DISCOVER: seed([]),
        }}
      />,
    );
    const text = textOf(html);
    assert.match(text, /Cellars/);
    // D18: "N bottles · M open"; one kind reads as its name alone.
    assert.match(text, /Home\s*2 bottles · 1 open\s*Wine/);
    // CEL-5: the index carries no Edit; Edit lives on the shelf.
    assert.doesNotMatch(html, /\/edit"/);
    assert.doesNotMatch(text, /\bEdit\b/);
    assert.match(text, /Lake House\s*(?:TT\s*)?Test Two · 2 bottles\s*Wine/);
    assert.equal(html.match(/data-slot="cellar-card-mosaic"/g)?.length, 2);
    // Containers lose their outline (CEL-5): no border on a card.
    const card = html.match(/<article[^>]*data-slot="cellar-card"[^>]*>/)?.[0];
    assert.ok(card);
    assert.doesNotMatch(card, /\bborder\b/);
  });

  test("an empty cellar is one well with the glyph (CEL-11, STATES-4) and sorts last (STATES-11)", () => {
    const empty = cellarEdge("c0", "Gift Closet", "me");
    empty.node.itemCounts = { ...empty.node.itemCounts, wine: 0, total: 0 };
    const html = render(
      <Cellars
        userId="me"
        sections={{
          MINE: seed([
            withExtras(empty, 0, []) as never,
            withExtras(cellarEdge("c1", "Home", "me"), 0, ["Hillside"]),
          ]),
          FRIENDS: seed([]),
          DISCOVER: seed([]),
        }}
      />,
    );
    const text = textOf(html);
    assert.ok(text.indexOf("Home") < text.indexOf("Gift Closet"));
    assert.match(text, /Gift Closet\s*Empty/);
    const mosaics = [
      ...html.matchAll(/<div[^>]*data-slot="cellar-card-mosaic"[^>]*>/g),
    ].map((m) => m[0]);
    assert.equal(mosaics.length, 2);
    assert.doesNotMatch(mosaics[0] ?? "", /data-empty/);
    assert.match(mosaics[1] ?? "", /data-empty/);
  });

  test("New cellar opens the sheet in place: an outlined button, not a link (CEL-3, H5-61)", () => {
    const html = render(
      <Cellars
        userId="me"
        sections={{
          MINE: seed([cellarEdge("c1", "Home", "me")]),
          FRIENDS: seed([]),
          DISCOVER: seed([]),
        }}
      />,
    );
    assert.doesNotMatch(html, /href="\/cellars\/add"/);
    const button = html.match(
      /<button[^>]*aria-haspopup="dialog"[^>]*>(?:(?!<\/button>).)*New cellar/,
    )?.[0];
    assert.ok(button, "New cellar is a button that opens a dialog");
    assert.match(button, /border-edge-2/);
    // The tab root's title (CEL-8, H-40): 34/38 at 300.
    assert.match(html, /<h1[^>]*class="[^"]*\bt-large\b[^"]*"[^>]*>Cellars</);
  });

  test("Drink soon sits between the segment and Yours", () => {
    const html = render(
      <Cellars
        userId="me"
        sections={{
          MINE: seed([cellarEdge("c1", "Home", "me")]),
          FRIENDS: seed([]),
          DISCOVER: seed([]),
        }}
        drinkSoon={<section data-slot="drink-soon">soon</section>}
      />,
    );
    const segments = html.indexOf('data-slot="cellar-segments"');
    const soon = html.indexOf('data-slot="drink-soon"');
    const yours = html.indexOf('data-section="MINE"');
    assert.ok(segments < soon && soon < yours);
  });

  test("Yours that failed to load: the shared error with Try again (H5-18)", () => {
    const html = render(
      <Cellars
        userId="me"
        sections={{
          MINE: {
            page: { rows: [], endCursor: null, hasNextPage: false },
            failure: { code: "INTERNAL", message: "boom" } as never,
          },
          FRIENDS: seed([]),
          DISCOVER: seed([]),
        }}
      />,
    );
    assert.match(textOf(html), /Couldn(?:'|&#x27;)t load your cellars/);
    assert.match(html, /role="alert"/);
    assert.match(textOf(html), /Try again/);
    assert.doesNotMatch(textOf(html), /boom/);
  });

  test("the mosaic: a label plate for a bottle with no photo", () => {
    const html = render(
      <Cellars
        userId="me"
        sections={{
          MINE: seed([
            withExtras(cellarEdge("c1", "Home", "me"), 0, [
              "Hillside Garnacha",
            ]),
          ]),
          FRIENDS: seed([]),
          DISCOVER: seed([]),
        }}
      />,
    );
    assert.equal(html.match(/data-slot="label-plate"/g)?.length, 1);
    assert.match(textOf(html), /Hillside Garnacha/);
  });
});

describe("/cellars card words (D18, CEL-6)", () => {
  const kinds = (...pairs: [string, number][]) =>
    pairs.map(([type, count]) => ({ type, label: type, count })) as never;

  test("the count counts bottles; a cellar of only coffee and tea counts bags", async () => {
    const { cardCountLine } = await import("./list/index-card");
    assert.equal(
      cardCountLine({ bottles: 27, open: 5, kinds: kinds(["WINE", 27]) }),
      "27 bottles · 5 open",
    );
    assert.equal(
      cardCountLine({ bottles: 1, open: 0, kinds: kinds(["BEER", 1]) }),
      "1 bottle",
    );
    assert.equal(
      cardCountLine({
        bottles: 24,
        open: 4,
        kinds: kinds(["COFFEE", 11], ["TEA", 13]),
      }),
      "24 bags · 4 open",
    );
    assert.equal(
      cardCountLine({
        bottles: 12,
        open: 0,
        kinds: kinds(["COFFEE", 11], ["WINE", 1]),
      }),
      "12 bottles",
    );
    assert.equal(cardCountLine({ bottles: 0, open: 0, kinds: [] }), "Empty");
  });

  test("the kinds line: plural nouns in the owner's order; one kind is its name", async () => {
    const { cardKindsLine } = await import("./list/index-card");
    assert.equal(
      cardKindsLine({
        kinds: kinds(["BEER", 3], ["WINE", 21], ["SPIRIT", 2], ["TEA", 1]),
      }),
      "3 beers · 21 wines · 2 spirits · 1 tea",
    );
    assert.equal(
      cardKindsLine({
        kinds: [{ type: "WINE", label: "Wine", count: 52 }],
      }),
      "Wine",
    );
    assert.equal(cardKindsLine({ kinds: [] }), "");
  });

  test("shared by you: who keeps it with you", async () => {
    const { sharedWithLabel } = await import("./list/index-card");
    assert.equal(sharedWithLabel([]), null);
    assert.equal(sharedWithLabel(["Maya Chen"]), "With Maya Chen");
    assert.equal(sharedWithLabel(["Maya", "Sam"]), "With Maya and Sam");
    assert.equal(
      sharedWithLabel(["Maya", "Sam", "Jo"]),
      "With Maya and 2 others",
    );
  });

  test("a co-owned cellar names the others, never the viewer", () => {
    const edge = cellarEdge("c1", "Lake House", "me");
    edge.node.coOwnerIds = ["maya"] as never;
    edge.node.coOwners = {
      edges: [{ node: person("maya", "Maya Chen") }],
    } as never;
    const html = render(
      <Cellars
        userId="me"
        sections={{ MINE: seed([edge]), FRIENDS: seed([]), DISCOVER: seed([]) }}
      />,
    );
    assert.match(textOf(html), /Lake House\s*With Maya Chen · 2 bottles/);
    assert.doesNotMatch(textOf(html), /With me/);
  });
});

describe("Drink soon on the Cellars index (CEL-1, WALK-5, WALK-6)", () => {
  const node = (
    id: string,
    over: Record<string, unknown> = {},
    item: Record<string, unknown> = {},
  ) => ({
    reason: "SEALED",
    urgency: "PAST",
    openDays: null,
    openLifeFromDays: null,
    openLifeUntilDays: null,
    window: { until: "2011-01-31", untilSource: "TYPICAL" },
    bottle: {
      __typename: "CellarItem",
      id,
      cellarId: "c1",
      displayImage: null,
      item: {
        __typename: "Beer",
        id: `i-${id}`,
        type: "BEER",
        name: `Bottle ${id}`,
        ...item,
      },
    },
    ...over,
  });

  test("each row says why: ended, ends, your date (or how long it has been open, off the index)", async () => {
    const { soonRowsFromNodes } = await import(
      "@/app/(authenticated)/cellars/(list)/drink-soon"
    );
    const rows = soonRowsFromNodes(
      [
        node("a"),
        node("b", {
          urgency: "SOON",
          window: { until: "2026-03-01", untilSource: "TYPICAL" },
        }),
        node("c", {
          urgency: "SOON",
          window: { until: "2027-02-01", untilSource: "USER" },
        }),
        node("d", {
          reason: "OPENED",
          openDays: 12,
          openLifeFromDays: 3,
          openLifeUntilDays: 5,
          window: null,
        }),
        // Nothing to say why: no row.
        node("e", { window: null }),
      ] as never,
      "2026-12-08",
      { opened: true },
    );
    assert.deepEqual(
      rows.map((row) => row.meta),
      [
        "Sealed · ended Jan 2011",
        "Sealed · ends Mar",
        "Sealed · your date: drink by Feb 2027",
        "Open 12 days · keeps 3–5 days",
      ],
    );
    // Each row goes to the bottle's page.
    assert.equal(rows[0]?.href, "/cellars/c1/beers/a");
    // The index lists sealed bottles only: the opened stay on Home's Open
    // rail (RA-18 (4)).
    const sealed = soonRowsFromNodes(
      [node("a"), node("d", { reason: "OPENED", window: null })] as never,
      "2026-12-08",
    );
    assert.deepEqual(
      sealed.map((row) => row.id),
      ["a"],
    );
  });

  test("the panel: three rows, links with a chevron and no action; See all with how many", async () => {
    const { soonRowsFromNodes } = await import(
      "@/app/(authenticated)/cellars/(list)/drink-soon"
    );
    const { DrinkSoonPanel } = await import(
      "@/app/(authenticated)/cellars/(list)/DrinkSoonPanel"
    );
    const rows = soonRowsFromNodes(
      [node("a"), node("b"), node("c")] as never,
      "2026-12-08",
    );
    const html = render(<DrinkSoonPanel rows={rows} total={79} />);
    assert.match(textOf(html), /Drink soon\s*79\s*See all/);
    assert.match(html, /aria-label="See all 79 to drink soon"/);
    assert.match(html, /href="\/cellars\/drink-soon"/);
    assert.equal(html.match(/data-kind="drink-soon"/g)?.length, 3);
    assert.match(
      html,
      /aria-label="Bottle a, Sealed · ended Jan 2011"[^>]*>|href="\/cellars\/c1\/beers\/a"/,
    );
    // WALK-6: nothing on a row opens the bottle.
    assert.doesNotMatch(html, /<button/);
    assert.doesNotMatch(textOf(html), /\bOpen\b/);
  });

  test("F-79 (C-core-10): the row title and a cellar card's name take their size from a t-* utility", async () => {
    const { soonRowsFromNodes } = await import(
      "@/app/(authenticated)/cellars/(list)/drink-soon"
    );
    const { DrinkSoonPanel } = await import(
      "@/app/(authenticated)/cellars/(list)/DrinkSoonPanel"
    );
    const rows = soonRowsFromNodes([node("a")] as never, "2026-12-08");
    const panel = render(<DrinkSoonPanel rows={rows} total={1} />);
    const title = /<span class="([^"]*)">Bottle a<\/span>/.exec(panel)?.[1];
    assert.ok(title !== undefined, "the row title is drawn");
    assert.match(title, /\bt-body\b/);
    assert.doesNotMatch(title, /text-\[\d/);

    const index = render(
      <Cellars
        userId="me"
        sections={{
          MINE: seed([cellarEdge("c1", "Home Cellar", "me")]),
          FRIENDS: seed([]),
          DISCOVER: seed([]),
        }}
      />,
    );
    const name = /<a [^>]*href="\/cellars\/c1\/items"[^>]*>/.exec(index)?.[0];
    assert.ok(name !== undefined, "the card's name link is drawn");
    assert.match(name, /\bt-title\b/);
    // The phone size is the utility's; only md's 22 stays (FR-7's token).
    assert.doesNotMatch(name, /[\s"]text-\[\d/);
  });

  test("nothing due: no panel; all of it shown: no See all", async () => {
    const { soonRowsFromNodes } = await import(
      "@/app/(authenticated)/cellars/(list)/drink-soon"
    );
    const { DrinkSoonPanel } = await import(
      "@/app/(authenticated)/cellars/(list)/DrinkSoonPanel"
    );
    assert.equal(render(<DrinkSoonPanel rows={[]} total={0} />), "");
    const rows = soonRowsFromNodes([node("a")] as never, "2026-12-08");
    assert.doesNotMatch(
      render(<DrinkSoonPanel rows={rows} total={1} />),
      /See all/,
    );
  });
});
