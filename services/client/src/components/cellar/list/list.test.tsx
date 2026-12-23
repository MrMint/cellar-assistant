/**
 * The cellar list (C1), server-rendered the way the first paint is: the
 * top (name, bottles, Edit, view), the count strip, tiles by the Arrange
 * sheet's choice, the Needs-details count against the seeded drafts, and the
 * kit's no-match wording. Names come from the demo seed.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";
import { stripStyleBlocks, textOf } from "@/test-support/markup";
import { DRAFTS } from "../../../../../actors/scripts/demo-seed-data";
import { LIST_GRID_CLASS } from "./list-grid";

mock.module("next/image", () => ({
  default: (props: { alt: string }) => (
    <span data-next-image="photo" data-alt={props.alt} />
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

const { AddedToday } = await import("./AddedToday");
const { CellarList } = await import("./CellarList");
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
    type: "BEER",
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
    href: `/cellars/c1/beers/b${n}`,
    ...over,
  };
};

const bottles = [
  bottle({
    name: "Copper Kettle Amber",
    maker: "Demo Brewing",
    makerId: "m1",
    style: "Amber",
    rating: 4,
  }),
  bottle({
    name: "Ridge Pils",
    maker: "Demo Brewing",
    style: "Pilsner",
    open: true,
    percent: 40,
  }),
  bottle({
    name: "Hillside Garnacha",
    type: "WINE",
    maker: "Demo Valley Cellars",
    note: "Bright, then dusty",
    noteDate: "2026-01-02T00:00:00Z",
  }),
];

const props = (over: Partial<Props> = {}): Props => ({
  source: { kind: "cellar", id: "c1", name: "Home" },
  bottles,
  bottleCount: 3,
  capped: false,
  search: "",
  status: "in-cellar",
  statusCounts: { "in-cellar": 3, finished: 1, all: 4 },
  needsDetails: 0,
  canEdit: true,
  ...over,
});

describe("the cellar list", () => {
  test("the top: name, bottles, Select, the view and the count strip", () => {
    const html = render(<CellarList {...props()} />);
    const text = textOf(html);
    assert.match(html, /<h1[^>]*>Home<\/h1>/);
    // D18: the count line names the open bottles.
    assert.match(text, /3 bottles · 1 open/);
    // Select-phone S10: Select beside the name, Edit cellar behind ⋯. H5-62:
    // never the edit route.
    assert.match(html, /<button[^>]*>Select<\/button>/);
    assert.match(html, /aria-label="More for Home"/);
    assert.doesNotMatch(html, /href="\/cellars\/c1\/edit"/);
    assert.match(html, /aria-label="View"/);
    assert.match(html, /aria-label="Search this cellar"/);
    // All-bottles: the Open switch, then "3 All", then kinds in the owner's
    // order, count over label, no glyph; a kind it never held has no cell.
    assert.match(text, /Open\s*1\s*3\s*All\s*2\s*Beer\s*1\s*Wine/);
    assert.match(html, /aria-pressed="false" aria-label="Open only, 1 bottle"/);
    assert.match(html, /aria-pressed="true" aria-label="All, 3 bottles"/);
    assert.doesNotMatch(text, /Spirit/);
  });

  test("a friend's shelf names its owner and has no Edit (CEL-42)", () => {
    const html = render(
      <CellarList {...props({ canEdit: false, ownerName: "Sam" })} />,
    );
    assert.match(textOf(html), /Sam · 3 bottles/);
    assert.doesNotMatch(html, />Edit</);
  });

  test("a friend's shelf shows the owner's rating, read-only (F-126, FR-10)", () => {
    const html = render(
      <CellarList
        {...props({
          canEdit: false,
          ownerName: "Sam",
          // The viewer rated the amber 4; Sam rated it 3.5.
          bottles: bottles.map((b) =>
            b.name === "Copper Kettle Amber" ? { ...b, ownerRating: 3.5 } : b,
          ),
        })}
      />,
    );
    assert.match(html, /aria-label="Sam&#x27;s rating 3\.5 stars"/);
    assert.doesNotMatch(html, /data-slot="cellar-tile-rate"/);
    assert.doesNotMatch(html, /Your rating for/);
    // Your own shelf keeps your stars and the sheet behind them.
    const own = render(<CellarList {...props()} />);
    assert.match(
      own,
      /aria-label="Your rating for Copper Kettle Amber, 4\.0, change it"/,
    );
  });

  test("an empty cellar: the frame alone, no count, search or strip (CEL-38)", () => {
    const html = render(
      <CellarList
        {...props({
          bottles: [],
          bottleCount: 0,
          empty: true,
          body: <p>frame</p>,
        })}
      />,
    );
    assert.doesNotMatch(html, /Search this cellar/);
    assert.doesNotMatch(html, /aria-label="View"/);
    assert.doesNotMatch(html, /data-slot="count-filters"/);
    assert.doesNotMatch(html, /data-slot="cellar-list-count"/);
    // R-388: a file is most use here, so ⋯ stands beside Edit.
    assert.match(html, /data-slot="cellar-edit"/);
    assert.match(html, /aria-label="More for Home"/);
  });

  test("CELLAR-15: everything finished: add one, or see the finished", () => {
    const html = render(
      <CellarList
        {...props({
          bottles: [],
          bottleCount: 0,
          statusCounts: { "in-cellar": 0, finished: 2, all: 2 },
        })}
      />,
    );
    const text = textOf(html);
    assert.match(text, /Nothing left in Home/);
    assert.match(text, /Add an item/);
    assert.match(text, /Show 2 finished/);
    assert.doesNotMatch(text, /Show all|No bottle here/);
  });

  test("CELLAR-21: who can look and where, in the form's words", () => {
    const own = textOf(
      render(
        <CellarList
          {...props({ privacy: "FRIENDS", place: "Hollow Oak Brewing" })}
        />,
      ),
    );
    assert.match(own, /Your friends can look · Hollow Oak Brewing/);
    // A place the server kept back leaves no trace.
    const friend = render(
      <CellarList {...props({ canEdit: false, ownerName: "Sam" })} />,
    );
    assert.doesNotMatch(friend, /data-slot="cellar-access"/);
  });

  test("CELLAR-22, FRESH-2: Open and Wine hold together, with the wine's styles", () => {
    const wines = [
      bottle({ type: "WINE", name: "Red one", wineStyle: "Red", open: true }),
      bottle({ type: "WINE", name: "White one", wineStyle: "White" }),
      bottle({ type: "BEER", name: "Open ale", open: true }),
    ];
    const html = render(
      <CellarList {...props({ bottles: wines })} />,
      "?types=WINE&open=1",
    );
    assert.equal([...html.matchAll(/data-slot="cellar-list-tile"/g)].length, 1);
    const text = textOf(html);
    assert.match(text, /Red one/);
    // V3-11: while Open is on, the counts are of the open ones.
    assert.match(text, /2\s*All\b/);
    assert.match(text, /1\s*All wine\s*1\s*Red/);
    assert.doesNotMatch(text, /White/);
    assert.match(text, /3 bottles · 2 open · 1 match/);
    const pressed = [...html.matchAll(/aria-pressed="true"/g)].length;
    assert.equal(pressed, 3, "Open, Wine and All wine");
  });

  test("Finished: the header counts finished, a pressed chip clears it (CEL-31)", () => {
    const html = render(
      <CellarList
        {...props({ status: "finished", bottleCount: 1, body: <p>diary</p> })}
      />,
    );
    assert.match(textOf(html), /1 finished/);
    assert.match(html, /data-slot="cellar-status-chip"/);
  });

  test("CELLAR-3: single tiles fill the gap a wide note tile leaves", () => {
    assert.match(LIST_GRID_CLASS, /\bgrid-flow-dense\b/);
  });

  test("tiles A–Z by default, with the open badge and the wide note tile", () => {
    const html = render(<CellarList {...props()} />);
    const names = [...html.matchAll(/data-slot="cellar-list-tile"/g)];
    assert.equal(names.length, 3);
    const text = textOf(html);
    assert.ok(
      text.indexOf("Copper Kettle Amber") < text.indexOf("Hillside Garnacha"),
    );
    assert.ok(text.indexOf("Hillside Garnacha") < text.indexOf("Ridge Pils"));
    assert.match(text, /Open · 40%/);
    assert.match(text, /“Bright, then dusty”/);
    assert.match(text, /Jan 2, 2026/);
  });

  test("by maker: a header per maker, a maker of one joins Other makers", () => {
    const html = render(<CellarList {...props()} />, "?sort=maker");
    const headers = [
      ...html.matchAll(
        /data-slot="cellar-section-header"[\s\S]*?<span class="[^"]*t-section [^"]*">([^<]+)</g,
      ),
    ].map((m) => m[1]);
    assert.deepEqual(headers, ["Demo Brewing", "Other makers"]);
    // CEL-28: the maker's head is a door to its page; F-129 (FI2-5): its
    // control is the board's up-and-down "Jump to a maker", not a fold.
    assert.match(
      html,
      /href="\/makers\/m1"[^>]*data-slot="cellar-section-door"|data-slot="cellar-section-door"[^>]*href="\/makers\/m1"/,
    );
    assert.match(
      html,
      /aria-label="Jump to a maker" data-slot="cellar-section-jump"[\s\S]*?<path d="M8 9\.5l4-4 4 4M8 14\.5l4 4 4-4"/,
    );
    assert.doesNotMatch(html, /aria-expanded="true" aria-label="Hide /);
    // F-129: a group's tiles are standard tiles, two to a row; the note
    // tile (A to Z's wide tile) does not stand in a group.
    assert.doesNotMatch(html, /data-wide=""|Bright, then dusty/);
    assert.equal([...html.matchAll(/col-span-2/g)].length, 0);
    // CEL-30: Others draws no average (its one bottle is unrated anyway;
    // the Demo Brewing average of 4.0 is the only one).
    assert.equal([...html.matchAll(/your average/g)].length, 1);
  });

  test("rows view, and the Open filter from the URL", () => {
    const html = render(<CellarList {...props()} />, "?view=rows&open=1");
    const rows = [...html.matchAll(/data-slot="cellar-list-row"/g)];
    assert.equal(rows.length, 1);
    assert.match(textOf(html), /Ridge Pils/);
  });

  test("a search with nothing: the kit's words and one action", () => {
    const html = render(
      <CellarList {...props({ bottles: [], search: "smoky" })} />,
    );
    const text = textOf(html);
    assert.match(text, /No bottle matches “smoky”/);
    assert.match(text, /Clear search/);
    // ADD-86: on your own shelf, a solid Add it and the hint.
    assert.match(text, /Check the spelling, or add it\./);
    // CELLAR-17: Type it, with the name that was searched for.
    assert.match(
      html,
      /href="\/add\/import\?mode=type&amp;cellar=c1&amp;name=smoky"[^>]*>.*Add it/,
    );
  });

  test("a search with nothing here: a match elsewhere leads (CEL-39)", () => {
    const html = render(
      <CellarList
        {...props({
          bottles: [],
          search: "pliny",
          elsewhere: <div data-slot="cellar-search-elsewhere">In Lake</div>,
        })}
      />,
    );
    assert.ok(html.indexOf("In Lake") < html.indexOf("No bottle matches"));
    // FRESH-4: and it is said that this cellar has none.
    assert.ok(
      html.indexOf("Nothing in Home matches “pliny”") < html.indexOf("In Lake"),
    );
    // The no-match block hides while the elsewhere block is in the frame.
    assert.match(
      html,
      /has-\[\[data-slot=cellar-search-elsewhere\]\]:\[&amp;_\[data-slot=cellar-no-match\]\]:hidden/,
    );
  });

  test("To finish: the seeded drafts' count per cellar, as the To finish row (H5-1)", () => {
    // Me's cellars each carry one seeded draft (demo-seed-data DRAFTS).
    for (const cellar of ["home", "lake"]) {
      const seeded = DRAFTS.filter(
        (d) => d.owner === "me" && d.cellar === cellar,
      ).length;
      assert.equal(seeded, 1, `seeded drafts in ${cellar}`);
      const html = render(<CellarList {...props({ needsDetails: seeded })} />);
      assert.match(html, /href="\/to-finish\?cellar=c1"/);
      assert.match(textOf(html), /1 to finish/);
    }
    const none = render(<CellarList {...props({ needsDetails: 0 })} />);
    assert.doesNotMatch(none, /to-finish/);
  });

  test("tiles: rated stars open the rating sheet, unrated have none (H5-27, CEL-43)", () => {
    const html = render(<CellarList {...props()} />);
    const rate = [...html.matchAll(/data-slot="cellar-tile-rate"/g)];
    assert.equal(rate.length, 1, "only the rated tile has a rate button");
    assert.match(html, /aria-label="Your rating for [^",]+, 4.0, change it"/);
  });

  test("a tile links to its page with the shelf and its order (MC-pager)", () => {
    const html = render(<CellarList {...props()} />, "?sort=rating");
    assert.match(
      html,
      /href="\/cellars\/c1\/beers\/b\d+\?from=c1&amp;sort=rating"/,
    );
  });

  test("rows: your rating leads the meta, a chevron ends the row (CEL-34)", () => {
    const html = render(<CellarList {...props()} />, "?view=rows");
    const text = textOf(html);
    assert.match(
      text,
      /Copper Kettle Amber\s*4\.0\s*your rating\s*·\s*Amber\s*Demo Brewing/,
    );
    assert.doesNotMatch(html, /data-slot="cellar-list-row"[^>]*border/);
  });
});

describe("Added today (F-130, W2-13)", () => {
  test("its tiles are a grid column wide, so the rail's edge meets the grid's", () => {
    const html = render(
      <AddedToday bottles={bottles.slice(0, 2)} onPeek={() => {}} />,
    );
    const tiles = [
      ...html.matchAll(/data-slot="cellar-added-today-tile" class="([^"]*)"/g),
    ].map((m) => m[1] ?? "");
    assert.equal(tiles.length, 2);
    // LIST_GRID_CLASS: two columns 16 apart, so a column is half less 8,
    // and the rail keeps the same 16 between tiles.
    assert.match(LIST_GRID_CLASS, /grid-cols-2 gap-4/);
    for (const cls of tiles) {
      assert.match(cls, /(^| )w-\[calc\(50%-0\.5rem\)\]( |$)/);
      assert.doesNotMatch(cls, /(^| )w-40( |$)/);
    }
    assert.match(html, /class="-mx-4 flex snap-x scroll-px-4 gap-4 /);
  });
});

describe("the third look (qa2 cellar-c)", () => {
  test("V3-23: in Rows, Added today is rows, without a second copy of an id", () => {
    const html = render(
      <AddedToday
        bottles={bottles.slice(0, 2)}
        view="rows"
        onPeek={() => {}}
      />,
    );
    assert.equal([...html.matchAll(/data-slot="cellar-list-row"/g)].length, 2);
    assert.doesNotMatch(html, /data-slot="cellar-list-tile"/);
    // The list below carries the same bottles, and their ids.
    assert.doesNotMatch(
      html,
      /data-slot="cellar-list-row"[^>]*id="|id="[^"]*"[^>]*data-slot="cellar-list-row"/,
    );
  });

  test("V3-24: somebody else's empty cellar says whose it is", () => {
    const html = render(
      <CellarList
        {...props({
          canEdit: false,
          ownerName: "Sam",
          bottles: [],
          bottleCount: 0,
          empty: true,
          body: <p>frame</p>,
        })}
      />,
    );
    assert.match(html, /data-slot="cellar-list-count"[^>]*>Sam</);
  });

  test("H-79: the compact bar's Back is out of the page until the bar shows", () => {
    const bar = render(<CellarList {...props()} />).match(
      /<div[^>]*data-slot="cellar-list-compact"[\s\S]*?class="([^"]*)"[\s\S]*?class="([^"]*)"/,
    );
    assert.match(`${bar?.[1]} ${bar?.[2]}`, /(^| )invisible( |$)/);
  });
});

describe("All bottles", () => {
  const cellars = [
    { id: "lake", name: "Lake House" },
    { id: "home", name: "Home Cellar" },
  ];
  const at = (index: number, over: Partial<Bottle>) =>
    bottle({ ...over, cellar: cellars[index], where: cellars[index]?.name });
  const everywhere = [
    at(0, { name: "Ridge Pils", maker: "Demo Brewing", style: "Pilsner" }),
    at(1, { name: "Demo Amber", maker: "Demo Brewing", style: "Amber" }),
  ];
  const all = (over: Partial<Props> = {}): Props =>
    props({
      source: { kind: "all", cellars },
      bottles: everywhere,
      bottleCount: 2,
      statusCounts: { "in-cellar": 2, finished: 0, all: 2 },
      kinds: ["BEER", "WINE"],
      ...over,
    });

  test("the head counts cellars; there is nothing of one cellar's to edit", () => {
    const html = render(<CellarList {...all()} />);
    assert.match(html, /<h1[^>]*>All bottles<\/h1>/);
    assert.match(textOf(html), /All bottles 2 cellars/);
    assert.doesNotMatch(html, /cellar-edit|cellar-share|to-finish/);
    assert.match(html, /aria-label="Search all bottles"/);
    // A kind you own keeps its place at 0.
    assert.match(html, /aria-label="Wine, 0 bottles"/);
  });

  test("a tile says its cellar, and its maker only when the name does not", () => {
    const html = render(<CellarList {...all()} />);
    const text = textOf(html);
    assert.match(text, /Pilsner · Demo Brewing\s*Lake House/);
    assert.match(text, /Amber\s*Home Cellar/);
    assert.doesNotMatch(text, /Amber · Demo Brewing/);
    // The link's name has the cellar too, and names no cellar to page through.
    assert.match(html, /Ridge Pils<span class="sr-only">, Lake House</);
    assert.doesNotMatch(html, /[?&;]from=/);
  });

  test("by cellar, the head is the door and the maker comes back", () => {
    const html = render(<CellarList {...all()} />, "?sort=cellar");
    const text = textOf(html);
    assert.match(
      html,
      /href="\/cellars\/lake\/items"[^>]*data-slot="cellar-section-door"|data-slot="cellar-section-door"[^>]*href="\/cellars\/lake\/items"/,
    );
    assert.ok(text.indexOf("Lake House") < text.indexOf("Home Cellar"));
    assert.doesNotMatch(html, /cellar-tile-where|cellar-section-jump/);
    assert.match(text, /Pilsner\s*Demo Brewing/);
  });

  test("one cellar's list never groups by cellar, nor all by location", () => {
    assert.doesNotMatch(
      render(<CellarList {...props()} />, "?sort=cellar"),
      /cellar-section-header/,
    );
    assert.match(
      render(<CellarList {...all()} />, "?sort=location"),
      /aria-label="Arrange: A–Z"/,
    );
  });

  test("nothing matching: Clear search alone, no cellar to add it to", () => {
    const html = render(
      <CellarList {...all({ bottles: [], search: "guinness" })} />,
    );
    assert.match(textOf(html), /No bottle matches “guinness”/);
    assert.match(html, /Clear search/);
    assert.doesNotMatch(html, /Add it|\d cellars/);
  });

  test("a kind with nothing open keeps its strip, and says how back", () => {
    const html = render(<CellarList {...all()} />, "?types=BEER&open=1");
    assert.match(textOf(html), /No open beer\s*Clear filters/);
    assert.match(html, /aria-pressed="true" aria-label="Beer, 0 bottles"/);
    assert.match(html, /aria-label="Open only, 0 bottles"/);
  });
});
