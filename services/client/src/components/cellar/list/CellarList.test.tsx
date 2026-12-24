/**
 * fix-shelfb: the shelf under a search, under Finished and on a friend's
 * shelf, server-rendered as the first paint is (F-156..F-159, F-161,
 * H5-111). Words only; no seed data.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";
import { stripStyleBlocks, textOf } from "@/test-support/markup";

mock.module("next/image", () => ({
  default: (props: { alt: string; className?: string }) => (
    <span
      data-next-image="photo"
      data-alt={props.alt}
      className={props.className}
    />
  ),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    refresh: () => {},
    back: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/cellars/c1/items",
  useSearchParams: () => new URLSearchParams(),
}));

// H5-151: the pane's menu, stubbed to show the cellar it was handed.
mock.module("@/components/item/ItemPane", () => ({
  ItemPane: () => null,
  ItemPaneMenu: (props: { cellarId?: string | null }) => (
    <span data-slot="pane-menu" data-cellar={props.cellarId ?? "none"} />
  ),
  useItemPaneSource: () => ({}),
}));

const { AddedToday } = await import("./AddedToday");
const { BottlePane, BottlePhoto } = await import("./BottlePane");
const { CellarList, shareCellar } = await import("./CellarList");
type Props = Parameters<typeof CellarList>[0];
type Bottle = Props["bottles"][number];

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});

const render = (node: ReactNode, searchParams = "") =>
  stripStyleBlocks(
    renderToStaticMarkup(
      <Provider value={client}>
        <NuqsTestingAdapter searchParams={searchParams}>
          {node}
        </NuqsTestingAdapter>
      </Provider>,
    ),
  );

let n = 0;
const bottle = (over: Partial<Bottle>): Bottle => {
  n += 1;
  return {
    key: `b${n}`,
    itemId: `i${n}`,
    type: "WINE",
    name: `Bottle ${n}`,
    maker: null,
    year: null,
    makerId: null,
    style: null,
    photoUrl: null,
    photoPlaceholder: null,
    plate: null,
    rating: null,
    publicScore: null,
    publicCount: null,
    favorite: false,
    open: false,
    percent: 100,
    count: 1,
    match: null,
    note: null,
    noteDate: null,
    addedAt: null,
    href: `/cellars/c1/wines/b${n}`,
    ...over,
  };
};

const props = (over: Partial<Props> = {}): Props => ({
  source: { kind: "cellar", id: "c1", name: "Home" },
  bottles: [
    bottle({ name: "Estate Red", maker: "Alto Estate", makerId: "m1" }),
    bottle({ name: "Other White", maker: "Other House", makerId: "m2" }),
  ],
  bottleCount: 28,
  capped: false,
  search: "",
  status: "in-cellar",
  statusCounts: { "in-cellar": 28, finished: 2, all: 30 },
  needsDetails: 4,
  canEdit: true,
  kinds: ["WINE", "BEER"],
  ...over,
});

const arrangeTrigger = (html: string) =>
  html.match(
    /<button[^>]*data-slot="cellar-arrange"[^>]*>.*?<\/button>/,
  )?.[0] ?? "";

describe("a search on the shelf", () => {
  test("F-156/F-157: Arrange keeps the shelf's sort, its name and its label agree", () => {
    const html = render(
      <CellarList {...props({ search: "alto", openCount: 6 })} />,
      "?sort=maker",
    );
    const trigger = arrangeTrigger(html);
    assert.match(trigger, /aria-label="Arrange: Maker"/);
    assert.doesNotMatch(textOf(trigger), /Match/);
  });

  test("W2-11/F-158: the summary keeps '· N open' and adds '· N match'", () => {
    const html = render(
      <CellarList
        {...props({
          search: "estate",
          openCount: 6,
          bottles: [bottle({ name: "Estate Red", match: "NAME" })],
        })}
      />,
    );
    assert.match(textOf(html), /28 bottles · 6 open · 1 match/);
  });

  test("F-158: a search naming one maker leads with its row", () => {
    const html = render(
      <CellarList
        {...props({
          search: "alto",
          bottles: [
            bottle({ name: "Estate Red", maker: "Alto Estate", makerId: "m1" }),
          ],
        })}
      />,
    );
    assert.match(
      html,
      /href="\/makers\/m1"[^>]*data-slot="cellar-search-maker"|data-slot="cellar-search-maker"[^>]*href="\/makers\/m1"/,
    );
    assert.match(textOf(html), /Alto Estate\s*1 wine/);
    // Not on a friend's shelf.
    const friend = render(
      <CellarList
        {...props({
          search: "alto",
          canEdit: false,
          ownerName: "Test Two",
          bottles: [
            bottle({ name: "Estate Red", maker: "Alto Estate", makerId: "m1" }),
          ],
        })}
      />,
    );
    assert.doesNotMatch(friend, /cellar-search-maker/);
  });

  test("F-159: no To finish row on a search; no strip when nothing matches", () => {
    const shelf = render(<CellarList {...props()} />);
    assert.match(shelf, /href="\/to-finish\?cellar=c1"/);
    const found = render(
      <CellarList {...props({ search: "estate", bottles: [bottle({})] })} />,
    );
    assert.doesNotMatch(found, /to-finish/);
    const none = render(
      <CellarList {...props({ search: "zzqx", bottles: [] })} />,
    );
    assert.doesNotMatch(none, /to-finish/);
    assert.doesNotMatch(none, /data-slot="(count-filters|cellar-kinds)"/);
    assert.match(textOf(none), /No bottle matches “zzqx”/);
  });

  test("All bottles keeps Open and the kinds when a search finds nothing", () => {
    const none = render(
      <CellarList
        {...props({
          source: { kind: "all", cellars: [{ id: "c1", name: "Home" }] },
          search: "zzqx",
          bottles: [],
        })}
      />,
    );
    assert.match(none, /data-slot="cellar-kinds"/);
    assert.match(none, /data-slot="cellar-open-switch"/);
    assert.match(textOf(none), /No bottle matches “zzqx”/);
  });
});

describe("F-261: before the page hydrates at a desk", () => {
  test("the phone's toolbar search is hidden from md by CSS, not only by JS", () => {
    // The server renders with `desktop` false (no matchMedia), so until the
    // page hydrates the phone field would sit in a desk's toolbar beside the
    // header's (walk-b N4). From `md` it is display:none in the markup.
    const html = render(<CellarList {...props({ search: "red" })} />);
    const field = html.match(
      /<div[^>]*><div[^>]*data-slot="search-field"/,
    )?.[0];
    assert.ok(field, "the phone field is in the server markup");
    // R-579, R-583: with no room for "Search" beside the rest, whatever the
    // arrangement and the width, it has its own row.
    assert.match(field, /class="[^"]*\bgrow basis-29\b/);
    assert.match(
      html,
      /class="flex flex-wrap [^"]*"><div[^>]*><div[^>]*data-slot="search-field"/,
    );
    assert.match(
      html,
      /data-slot="cellar-list-controls"(?:(?!data-slot="search-field").)*data-slot="cellar-arrange"/s,
    );
    assert.doesNotMatch(html, /placeholder:text-transparent/);
    assert.match(field, /class="[^"]*\bmd:hidden\b/);
  });
});

describe("Finished", () => {
  test("F-159: no To finish row and no view toggle on the diary", () => {
    const html = render(
      <CellarList
        {...props({
          status: "finished",
          bottleCount: 2,
          body: <div data-slot="diary">diary</div>,
        })}
      />,
    );
    assert.doesNotMatch(html, /to-finish/);
    assert.doesNotMatch(html, /aria-label="View"/);
    assert.match(textOf(html), /2 finished/);
  });
});

describe("nouns", () => {
  test("F-161: a coffee and tea cellar counts bags", () => {
    const html = render(
      <CellarList
        {...props({
          kinds: ["COFFEE", "TEA"],
          bottleCount: 24,
          bottles: [bottle({ type: "COFFEE" })],
        })}
      />,
    );
    assert.match(textOf(html), /24 bags/);
    assert.doesNotMatch(textOf(html), /items/);
  });
});

describe("the desktop pane", () => {
  test("H5-151: its menu gets the shelf's cellar, so add opens on it", () => {
    const html = render(
      <BottlePane
        bottle={bottle({})}
        cellarId="c1"
        open
        onClose={() => {}}
        onExpand={() => {}}
      />,
    );
    assert.match(html, /data-slot="pane-menu" data-cellar="c1"/);
  });
});

describe("a friend's shelf", () => {
  test("H5-111: the wide tile never shows the viewer's own note", () => {
    const withNote = [
      bottle({ name: "Noted", note: "Viewer words", noteDate: "2026-01-02" }),
    ];
    const own = render(<CellarList {...props({ bottles: withNote })} />);
    assert.match(textOf(own), /Viewer words/);
    const friend = render(
      <CellarList
        {...props({ bottles: withNote, canEdit: false, ownerName: "Test Two" })}
      />,
    );
    assert.doesNotMatch(textOf(friend), /Viewer words/);
  });
});

describe("the kind strip at a desk", () => {
  test("F-66 (W-b-1): each kind cell keeps a 44 px target and its words", () => {
    const html = render(
      <CellarList
        {...props({
          bottles: [
            bottle({ type: "WINE" }),
            bottle({ type: "BEER" }),
            bottle({ type: "SPIRIT" }),
            bottle({ type: "TEA" }),
          ],
        })}
      />,
    );
    const strip =
      html.match(
        /<div[^>]*aria-label="Kind"[^>]*data-slot="cellar-kinds"[^>]*>/,
      )?.[0] ?? "";
    assert.ok(strip, "the strip renders");
    // H-17: a toolbar wider than its room takes a second line.
    assert.match(
      html,
      /data-slot="cellar-list-toolbar" class="[^"]*md:flex-wrap/,
    );
    const cells = html.match(/<button[^>]*data-kind="[^"]*"[^>]*>/g) ?? [];
    assert.equal(cells.length, 5);
    for (const cell of cells) assert.match(cell, /md:min-w-14\.5/);
  });
});

describe("Share (F-71)", () => {
  test("hands the shelf's link to the share sheet", async () => {
    const shared: ShareData[] = [];
    const g = globalThis as { window?: unknown };
    const had = g.window;
    g.window = { location: { origin: "https://cellar.test" } };
    try {
      await shareCellar("c1", "Home", {
        share: async (data) => {
          shared.push(data);
        },
      });
    } finally {
      g.window = had;
    }
    assert.deepEqual(shared, [
      { url: "https://cellar.test/cellars/c1/items", title: "Home" },
    ]);
  });
});

describe("Added today's badge (F-45)", () => {
  test("a bottle opened since it was added shows its open badge, not New", () => {
    const html = render(
      <AddedToday
        bottles={[
          bottle({ name: "Sealed one" }),
          bottle({ name: "Opened one", open: true, percent: 100 }),
        ]}
        onPeek={() => {}}
      />,
    );
    const tiles = html
      .split('data-slot="cellar-added-today-tile"')
      .slice(1)
      .map(textOf);
    assert.equal(tiles.length, 2);
    assert.match(tiles[0] ?? "", /New/);
    assert.match(tiles[1] ?? "", /Open · 100%/);
    assert.doesNotMatch(tiles[1] ?? "", /New/);
  });
});

describe("Added today's count (V1-33)", () => {
  test("counts bottles, as the shelf's head does, not tiles", () => {
    const html = render(
      <AddedToday
        bottles={[bottle({ count: 3 }), bottle({ count: 2 })]}
        onPeek={() => {}}
      />,
    );
    assert.match(textOf(html), /^\s*Added today\s*5\b/);
  });
});

describe("the pane's and quick look's photo (V1-25)", () => {
  test("shows the whole bottle, never cropped", () => {
    const html = render(
      <BottlePhoto bottle={bottle({ photoUrl: "/tall.jpg" })} sizes="440px" />,
    );
    assert.match(
      html,
      /data-next-image="photo"[^>]*class="[^"]*\bobject-contain\b/,
    );
    assert.doesNotMatch(html, /object-cover/);
  });
});

describe("the cellar's phone header (F-49)", () => {
  test("Back is AppBar's, named for Cellars, not a hand-made link", () => {
    const html = render(<CellarList {...props()} />);
    const top = html.slice(html.indexOf('data-slot="cellar-list-top"'));
    assert.doesNotMatch(top, /<a\b[^>]*aria-label="Cellars"/);
    assert.match(
      top,
      /<header data-slot="app-bar"[\s\S]*?<button[^>]*aria-label="Back to Cellars"/,
    );
    assert.match(top, /<h1 class="[^"]*\bt-screen\b[^"]*">Home<\/h1>/);
    assert.match(top, /data-slot="cellar-list-count"/);
  });
});
