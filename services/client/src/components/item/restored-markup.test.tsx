/**
 * Render tests for the item pages: X09's one item page (`ItemPageView`, for
 * the item URL and, with a bottle selected, the bottle URL), and the
 * restored `{T}Form.tsx` and `item/` leaves, asserting the **old** markup
 * where it survives.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { rgbaToThumbHash } from "thumbhash";
import { Client, Provider } from "urql";
import { stripStyleBlocks } from "@/test-support/markup";
import {
  NextImageConfig,
  nextImageModule,
  optimizedSrc,
} from "../../test-support/next-image";

mock.module("next/image", () => nextImageModule("art"));
mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/teas/t1",
  useSearchParams: () => new URLSearchParams(),
}));

const { ItemPageView } = await import("./ItemPageView");
const { ItemForm } = await import("./ItemForm");
const { ItemImage } = await import("./ItemImage");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
const render = (node: ReactNode) =>
  stripStyleBlocks(
    renderToStaticMarkup(<Provider value={client}>{node}</Provider>),
  );

type ItemView = Parameters<typeof ItemPageView>[0]["item"];

const tea: ItemView = {
  itemId: "t1",
  type: "TEA",
  name: "Dragonwell",
  description: "A green tea.",
  createdById: "me",
  isFavorite: false,
  isWantToTry: false,
  subTitlePhrases: ["Green", "Loose Leaf", "China", undefined],
  meta: ["2026", "Green tea"],
  facts: [
    { label: "Category", value: "Green" },
    { label: "Organic", value: "Yes" },
    { label: "Country", value: "China" },
  ],
  flavorProfile: "Chestnut",
  ingredients: null,
  image: null,
  brands: [
    {
      id: "ib",
      is_primary: true,
      brand: {
        id: "b",
        name: "West Lake",
        logo_url: null,
        brand_type: "tea_house",
      },
    },
  ],
  reviews: [],
  reviewsEndCursor: null,
  reviewsHasNextPage: false,
  myReview: null,
  everyone: { average: null, count: 0 },
  friends: { average: null, count: 0 },
  plate: { producer: "West Lake", name: "Dragonwell", origin: "China" },
  plateStyle: null,
};

type PageProps = Parameters<typeof ItemPageView>[0];

const page = (over: Partial<PageProps> = {}) =>
  render(
    <ItemPageView
      item={tea}
      bottles={[]}
      parent="/"
      cellars={[]}
      tierLists={[]}
      recipes={[]}
      addableCellars={[]}
      editHref={null}
      {...over}
    />,
  );

const bottle = (over: Partial<PageProps["bottles"][number]> = {}) => ({
  id: "b1",
  cellarId: "c",
  cellarName: "Home",
  openAt: null,
  emptyAt: null,
  percentageRemaining: 100,
  ...over,
});

describe("the stars button (F-149)", () => {
  test("its tap target is 44 px tall", () => {
    const html = page({
      item: { ...tea, myReview: { id: "r", score: 4, text: null } },
    });
    assert.match(
      html,
      /<button[^>]*aria-label="Change your rating"[^>]*min-h-11|<button[^>]*min-h-11[^>]*aria-label="Change your rating"/,
    );
  });
});

describe("ItemPageView in the desktop pane (F-5)", () => {
  const html = page({ pane: true });
  test("draws no second hero: the pane's own photo is the only picture", () => {
    assert.ok(!html.includes('data-slot="item-hero-picture"'));
    assert.ok(html.includes("Dragonwell"));
  });
  test("the title has the pane's full width, not a column beside a photo", () => {
    assert.ok(!/<header[^>]*md:flex-row/.test(html));
  });
});

describe("ItemPageView (X09: one item page)", () => {
  const html = page({
    tierLists: [
      { id: "e", band: 5, tier_list: { id: "l", name: "Best teas" } },
    ],
    recipes: [
      {
        id: "ri",
        quantity: 0.5,
        unit: "cup",
        is_optional: true,
        recipe: {
          id: "r",
          name: "Tea Punch",
          type: "cocktail",
          image_url: null,
          difficulty_level: 1,
        },
      },
      {
        id: "rf",
        quantity: 2,
        unit: "tbsp",
        is_optional: false,
        recipe: {
          id: "f",
          name: "Tea-Smoked Duck",
          type: "food",
          image_url: null,
          difficulty_level: 3,
        },
      },
    ],
    addableCellars: [{ id: "c", name: "Home" }],
    editHref: "/teas/t1/edit",
  });

  test("hero: one h1, one meta line ending with the maker (CEL-69)", () => {
    // The page's one h1: the AppBar has no title on the item page, and the
    // sections under it are h2s.
    assert.match(html, /<h1[^>]*>Dragonwell/);
    assert.equal(html.match(/<h1\b/g)?.length, 1);
    const meta = html.slice(html.indexOf('data-slot="item-subtitle"'));
    assert.match(meta, /^[^<]*>2026 · Green tea · West Lake</);
    // Country and region are About's now.
    assert.doesNotMatch(meta.slice(0, meta.indexOf("</p>")), /China/);
    // The maker's page is About's Maker row (H5-47).
    assert.match(html, /href="\/makers\/b"/);
    assert.match(html, /aria-label="Favorite Dragonwell"/);
  });

  test("CEL-70: the heart ends the stars row; Want to try while you hold none (FRESH-12)", () => {
    const verdict = html.slice(html.indexOf('data-slot="item-verdict"'));
    assert.ok(
      verdict.indexOf('id="your-review"') <
        verdict.indexOf('data-slot="item-heart"'),
    );
    assert.match(verdict, /aria-label="Favorite Dragonwell"/);
    assert.match(html, /Want to try/);
    assert.doesNotMatch(
      page({ bottles: [bottle({ id: "b1" })], bottlesTotal: 1 }),
      /Want to try/,
    );
  });

  test("CEL-78: the description is the hero's, folded past three lines with More", () => {
    const hero = html.slice(
      html.indexOf('data-testid="item-hero"'),
      html.indexOf("</header>", html.indexOf('data-testid="item-hero"')),
    );
    assert.match(hero, /data-slot="item-description"[^>]*>A green tea\.</);
    assert.doesNotMatch(hero, />More</);
    const long = page({ item: { ...tea, description: "Leaf ".repeat(40) } });
    const longHero = long.slice(long.indexOf('data-testid="item-hero"'));
    assert.match(longHero, /line-clamp-3/);
    assert.match(longHero, /aria-expanded="false"[^>]*>More</);
  });

  test("taste header: You · Friends · Everyone, words where there is no number", () => {
    const header = html.slice(html.indexOf('data-testid="taste-header"'));
    // Your cell is named by its own text, so the words drawn are in its name.
    assert.match(header, /Your rating<span class="sr-only">, rate it<\/span>/);
    // F-121 (FI2-14, FR-12): no "Friends –" when no friend has rated it.
    assert.doesNotMatch(header.slice(0, header.indexOf("</nav>")), /Friends/);
    assert.match(header, /aria-label="Everyone: No ratings yet"/);
    assert.match(header, /href="#your-review"/);
    // Grounded numbers only: never a percentage.
    assert.doesNotMatch(header.slice(0, header.indexOf("</nav>")), /%/);
  });

  test("taste header: your score, friends' and everyone's averages with counts", () => {
    const rated = page({
      item: {
        ...tea,
        myReview: { id: "r", score: 4.5, text: null },
        friends: { average: 4.25, count: 2 },
        everyone: { average: 3.9, count: 12 },
      },
    });
    assert.match(
      rated,
      /Your rating<span class="sr-only">, 4\.5 out of 5<\/span>/,
    );
    // The scores in the names are the ones drawn (WCAG 2.5.3).
    assert.match(rated, /aria-label="Friends 4\.3 out of 5, 2 friends"/);
    assert.match(rated, />4.3<!-- -->|>4.3</);
    assert.match(rated, /aria-label="Everyone: 3\.9 out of 5, 12 ratings"/);
  });

  test("taste header: the date you rated it under Your rating (F-151, H-130)", () => {
    const rated = page({
      item: {
        ...tea,
        myReview: {
          id: "r",
          score: 4.5,
          text: null,
          ratedAt: "2026-11-03T12:00:00Z",
        },
      },
    });
    const from = rated.indexOf('data-testid="taste-header"');
    const you = rated.slice(from, rated.indexOf("</a>", from));
    assert.match(you, /Your rating.*<time dateTime="2026-11-03T12:00:00Z">/s);
    // F-118 (W2-8): the dot is its own spaced span, not a leading space
    // the inline-flex link collapses into "Your rating· Nov 3".
    assert.match(
      you,
      /Your rating<span aria-hidden="true" class="mx-1[^"]*">·<\/span>/s,
    );
    assert.doesNotMatch(you, /> · </);
  });

  test("F-122: from a list, Your rank sits right under the rating", () => {
    const at = (markup: string, needle: string) => {
      const i = markup.indexOf(needle);
      assert.notEqual(i, -1, needle);
      return i;
    };
    const fromList = page({ fromListId: "l1" });
    assert.ok(
      at(fromList, 'data-testid="your-rank"') <
        at(fromList, 'data-slot="your-bottles"'),
    );
    assert.ok(
      at(fromList, 'data-slot="item-verdict"') <
        at(fromList, 'data-testid="your-rank"'),
    );
    // Opened any other way, the bottle block comes first (Cellars-Pour).
    const plain = page();
    assert.ok(
      at(plain, 'data-slot="your-bottles"') <
        at(plain, 'data-testid="your-rank"'),
    );
  });

  test("F-120: the verdict's score is the board's 64/60 thin numeral", () => {
    const verdict = html.slice(html.indexOf('data-slot="item-verdict"'));
    const cls = verdict.slice(0, verdict.indexOf(">"));
    // t-display is 64/60 at 200, -0.04em (globals.css, typeScale).
    assert.match(cls, /\[&amp;_\.t-score\]:t-display/);
  });

  test("fact sheet: every recorded attribute as a row, then the notes", () => {
    const facts = html.slice(html.indexOf('data-testid="item-facts"'));
    assert.match(facts, /<dt[^>]*>Organic<\/dt><dd[^>]*>Yes<\/dd>/);
    assert.match(facts, /<dt[^>]*>Country<\/dt><dd[^>]*>China<\/dd>/);
    assert.match(facts, />Flavor Profile</);
    assert.match(facts, />Chestnut</);
    assert.doesNotMatch(facts, /A green tea\./);
  });

  test("sections: the Maker row in About, food recipes only, reviews, lists", () => {
    // H5-47: the Maker row replaces the producer section.
    assert.doesNotMatch(html, />Tea house</);
    assert.doesNotMatch(html, /Tea Brands/);
    assert.match(html, /aria-label="West Lake, maker"/);
    // "Cocktails with this" (X14) carries the cocktail; this list cooks.
    assert.match(html, />Cook with this \(1\)</);
    assert.match(html, />Tea-Smoked Duck</);
    assert.doesNotMatch(html, />Tea Punch</);
    assert.match(html, /2 tbsp of Dragonwell/);
    // F-106 (FR-12): no board draws a Located in card.
    assert.doesNotMatch(html, />Located in</);
    assert.doesNotMatch(html, /Not in any cellar you can see\./);
    assert.match(html, />Your rank</);
    // ITM-54 / CC-3: the rank row waits on whose lists they are, so a
    // static render holds its place rather than naming a list as yours.
    assert.match(html, /Loading your rank/);
    // ITM-10: "Everyone" is drawn only when someone has rated it.
    assert.doesNotMatch(html, /data-testid="everyone"/);
    assert.match(html, /id="your-review"/);
    assert.match(html, /aria-label="Rate it"/);
    assert.match(html, />Add a note</);
    assert.match(html, /id="your-log"/);
    // F-105/F-106: the maker change lives in Edit details' Maker row now.
    assert.doesNotMatch(html, /Wrong maker/);
  });

  test("the menu disc, and no bottom ActionBar (Cellars-Bottles)", () => {
    assert.match(html, /<button[^>]*aria-label="More actions"/);
    assert.doesNotMatch(html, /data-testid="item-action-bar"/);
    // No bottles yet: the block says so (RA-14), with Add a bag as its act.
    assert.match(html, />No bags</);
    assert.match(html, />Add a bag</);
  });

  test("Your rank: Not ranked with Add to a list", () => {
    const unranked = page();
    const rank = unranked.slice(unranked.indexOf('data-testid="your-rank"'));
    assert.match(rank, />Not ranked</);
    assert.match(rank, />Add to a list</);
  });

  test("no cellar: Add a {noun} still opens the add sheet, its no-cellar door (F-125, H5-150)", () => {
    const none = page();
    assert.doesNotMatch(none, />Add to cellar</);
    // The sheet draws New cellar; the block never links away itself.
    assert.doesNotMatch(none, />Make a cellar</);
    const empty = none.slice(none.indexOf('data-slot="your-bottles-empty"'));
    assert.match(
      empty.slice(0, empty.indexOf("</div>")),
      /aria-haspopup="dialog"[^>]*>Add a bag</,
    );
  });

  test("F-120: the bottle block's state line is 26/30 at weight 300", () => {
    const status = html.slice(html.indexOf('data-slot="bottle-status"'));
    const cls = status.slice(0, status.indexOf(">"));
    assert.match(cls, /text-\[26px\]/);
    assert.match(cls, /leading-\[30px\]/);
    assert.match(cls, /font-light/);
    assert.doesNotMatch(cls, /t-title/);
  });

  test("no image, none of it held: the glyph over Add photo, the item's own picture (F-106)", () => {
    assert.match(html, /<header[^>]*data-bare=""/);
    assert.doesNotMatch(html, /data-slot="item-hero-picture"/);
    const plate = html.slice(html.indexOf('aria-label="Add photo"'));
    const tile = plate.slice(0, plate.indexOf("</button>"));
    assert.match(tile, /data-type="TEA"/);
    assert.match(tile, />Add photo</);
    // The board's plate is a raised fill with no outline.
    assert.match(tile, /bg-raised/);
    assert.doesNotMatch(html, /data-slot="item-plate"/);
    const hero = html.slice(
      html.indexOf('data-testid="item-hero"'),
      html.indexOf("</header>", html.indexOf('data-testid="item-hero"')),
    );
    assert.doesNotMatch(hero, /data-slot="label-plate"/);
  });

  test("a photo: whole, half a phone high, a tap opens it, no plate (OWNER-2)", () => {
    const shot = page({
      item: { ...tea, image: { url: "https://x/y.jpg", placeholder: null } },
    });
    assert.match(shot, /data-slot="item-hero-picture"/);
    assert.match(shot, /h-\[50svh\]/);
    assert.match(shot, /object-contain/);
    assert.match(shot, /aria-label="View the photo full screen"/);
    assert.doesNotMatch(shot, /data-slot="item-plate"/);
  });

  test("a wide photo's box is as tall as the photo, not half the phone (OWNER-2, H-9)", () => {
    const hash = rgbaToThumbHash(16, 9, new Uint8Array(16 * 9 * 4).fill(200));
    const shot = page({
      item: {
        ...tea,
        image: {
          url: "https://x/y.jpg",
          placeholder: `th:${btoa(String.fromCharCode(...hash))}`,
        },
      },
    });
    assert.match(shot, /--photo-ratio:1\.\d+/);
    assert.match(shot, /max-h-\[50svh\]/);
    assert.doesNotMatch(shot, /[" ]h-\[50svh\]/);
  });
});

describe("Your bottles (X09)", () => {
  test("RA-14: the lead's status on one line, one row per bottle, the cellar rows, Check in and no Log", () => {
    const html = page({
      bottles: [
        bottle({
          id: "b1",
          openAt: "2026-01-01T00:00:00Z",
          percentageRemaining: 40,
        }),
        bottle({ id: "b2", cellarName: "Garage" }),
      ],
      bottlesTotal: 2,
    });
    // A tea's bottles are bags (RA-14's nouns).
    assert.match(html, /aria-label="In your cellar"/);
    assert.match(html, /data-slot="bottle-status"[^>]*>40% left</);
    assert.match(html, />Steep…</);
    // The sealed one can't be opened while another is open.
    assert.doesNotMatch(html, />Open one</);
    assert.match(html, /href="\/cellars\/c"/);
    assert.match(html, />Check in</);
    assert.doesNotMatch(html, />Log…</);
    // Nothing is selected on the item's own URL (the breadcrumbs' own
    // aria-current is the page's, not a bottle's).
    assert.doesNotMatch(html, /aria-current="page"[^>]*>Home</);
    assert.doesNotMatch(html, /data-selected/);
    assert.doesNotMatch(html, /data-testid="selected-bottle"/);
  });
});

describe("the bottle route: the item page with that bottle selected (X09)", () => {
  const selected = (over: Record<string, unknown> = {}) => ({
    ...bottle(),
    isOwner: true,
    displayImage: null,
    ...over,
  });

  test("yours, sealed: Sealed with Open one, the Add photo plate, no second state line (ITM-87)", () => {
    const html = page({
      selected: selected(),
      bottles: [bottle()],
      parent: "/cellars/c/items",
    });
    // RA-14: a sealed bottle's verb is Open one; no Mark as opened.
    assert.match(html, /data-slot="bottle-status"[^>]*>Sealed</);
    assert.match(html, />Open one</);
    assert.doesNotMatch(html, />Mark as opened</);
    assert.match(html, /<button[^>]*aria-label="Add photo"/);
    assert.match(html, />Add photo</);
    // The board's plate: the type's glyph over the words, not a camera.
    const tile = html.slice(html.indexOf('aria-label="Add photo"'));
    const words = tile.slice(0, tile.indexOf(">Add photo<"));
    assert.match(words, /text-glyph/);
    assert.doesNotMatch(words, /lucide-camera/);
    assert.doesNotMatch(html, /data-testid="selected-bottle"/);
    assert.doesNotMatch(html, /This (tin|bag) · Home · Sealed/);
  });

  test("yours, opened: the level inline", () => {
    const html = page({
      selected: selected({
        openAt: "2026-01-01T00:00:00Z",
        percentageRemaining: 40,
      }),
      bottles: [
        bottle({ openAt: "2026-01-01T00:00:00Z", percentageRemaining: 40 }),
      ],
    });
    assert.match(html, /data-slot="bottle-status"[^>]*>40% left</);
    assert.match(
      html,
      /role="img"[^>]*aria-label="40% left"|aria-label="40% left"[^>]*role="img"/,
    );
    assert.doesNotMatch(html, />Mark as opened</);
  });

  test("yours, finished: still listed, with Restore and no Pour", () => {
    const html = page({
      selected: selected({
        openAt: "2026-01-01T00:00:00Z",
        emptyAt: "2026-01-03T00:00:00Z",
        percentageRemaining: 0,
      }),
      bottles: [],
    });
    assert.match(html, />Finished</);
    assert.match(html, />Put back</);
    assert.doesNotMatch(html, /aria-label="Steep from Home"/);
  });

  test("someone else's: read-only, no level, no photo tile, no Pour", () => {
    const html = page({
      selected: selected({ isOwner: false, cellarName: "Sam's" }),
    });
    assert.match(html, />This bag</);
    assert.match(html, />Sam&#x27;s</);
    assert.doesNotMatch(html, />Mark as opened</);
    assert.doesNotMatch(html, /aria-label="Add photo"/);
    assert.doesNotMatch(html, />Your bags</);
  });
});

describe("ItemImage (restored)", () => {
  test("a presigned photo goes through /_next/image at the old 500 px", () => {
    const photo = "https://files.test/cellar-files/item-image/i.jpg?sig=1";
    const html = renderToStaticMarkup(
      <NextImageConfig>
        <ItemImage
          url={photo}
          placeholder="png;base64,AAAA"
          fallback={<span data-testid="plate" />}
        />
      </NextImageConfig>,
    );
    assert.ok(html.includes(`${optimizedSrc(photo, 500)} 1x`), html);
    assert.ok(html.includes(`src="${optimizedSrc(photo, 1080)}"`));
    assert.match(
      html,
      /background-image:url\(&quot;data:image\/png;base64,AAAA/,
    );
    assert.doesNotMatch(html, /data-next-image="art"/);
  });
});

describe("ItemForm (restored {T}Form, edit mode)", () => {
  test("wine: the Edit details board's order (F-103), vintage as a year", () => {
    const html = render(
      <ItemForm
        id="w1"
        type="WINE"
        defaultValues={{
          name: "Barolo",
          description: "",
          country: "",
          attributes: { vintage: "2019-06-01", style: "RED" },
        }}
        onSavedHref="/wines/w1"
      />,
    );
    const labels = [...html.matchAll(/<label[^>]*>([^<]+)/g)].map(
      (match) => match[1],
    );
    assert.deepEqual(labels, [
      "Name",
      "Description",
      "Vintage",
      "Strength",
      "Style",
      "Variety",
      "Region",
      "Vineyard designation",
      "Special designation",
      "Country",
    ]);
    assert.match(html, /value="2019"/);
    assert.match(html, /type="submit"[^>]*>Save</);
  });

  test("tea: Organic and Fair Trade checkboxes", () => {
    const html = render(
      <ItemForm
        id="t1"
        type="TEA"
        defaultValues={{
          name: "Dragonwell",
          description: "",
          country: "",
          attributes: { isOrganic: "true" },
        }}
        onSavedHref="/teas/t1"
      />,
    );
    assert.match(html, />Organic</);
    assert.match(html, />Fair trade</);
    assert.match(html, /checked=""/);
  });
});

describe("one Maker row per type, on both URLs (H5-47)", () => {
  // The producer sections ("Winery", "Tea house") gave way to About's one
  // Maker row, the same for every type and on a bottle's URL.
  for (const type of [
    "WINE",
    "BEER",
    "SPIRIT",
    "COFFEE",
    "SAKE",
    "TEA",
  ] as const) {
    test(`${type}: the Maker row opens the maker's page`, () => {
      const item = { ...tea, type };
      for (const html of [
        page({ item }),
        page({
          item,
          selected: { ...bottle(), isOwner: true, displayImage: null },
          bottles: [bottle()],
        }),
      ]) {
        assert.match(html, /aria-label="West Lake, maker"/);
        assert.match(html, /href="\/makers\/b"/);
      }
    });
  }
});

describe("the board's section order (H5-47)", () => {
  test("verdict, bottles, Your rank, Your log, Seen at, About", () => {
    const html = page({ editHref: "/teas/t1/edit" });
    const at = (needle: string) => {
      const index = html.indexOf(needle);
      assert.ok(index >= 0, needle);
      return index;
    };
    const order = [
      at('data-slot="item-verdict"'),
      at('aria-label="In your cellar"'),
      at('data-testid="your-rank"'),
      at('id="your-log"'),
      at('data-testid="item-facts"'),
    ];
    assert.deepEqual(
      [...order].sort((a, b) => a - b),
      order,
    );
  });
});

describe("RA-11's check card (ADD-68)", () => {
  const guessed = {
    ...tea,
    checks: [
      { key: "category", label: "Style", value: "Green" },
      { key: "country", label: "Country", value: "China" },
    ],
  };
  test("the creator sees the first guess, one of two, with Change and Looks right", () => {
    const html = page({ item: guessed, editHref: "/teas/t1/edit" });
    const card = html.slice(html.indexOf('data-testid="check-card"'));
    assert.match(card, /Read from the label · 1 of 2/);
    assert.match(card, /Style · Green/);
    assert.match(card, /aria-label="Change the style"[^>]*>Change</);
    assert.match(
      card,
      /aria-label="Style Green: looks right"[^>]*>Looks right</,
    );
  });
  test("anyone else sees no card (only the creator may confirm)", () => {
    assert.doesNotMatch(page({ item: guessed }), /data-testid="check-card"/);
  });
});

describe("lists the API stops at 100 rows say so (gap #8)", () => {
  const user = { id: "me", displayName: "Me", avatarUrl: "" };

  test("Your bottles names what was held back (Located in is gone, F-106)", () => {
    const cellars = Array.from({ length: 100 }, (_, index) => ({
      id: `c${index}`,
      name: `Cellar ${index}`,
      createdBy: user,
      co_owners: [],
    }));
    const html = page({
      cellars,
      cellarsTotal: 140,
      tierLists: [
        { id: "e", band: 5, tier_list: { id: "l", name: "Best teas" } },
      ],
      tierListsTotal: 101,
      bottles: [bottle()],
      bottlesTotal: 60,
    });
    assert.doesNotMatch(html, /of 140 cellars/);
    // ITM-54: "Your rank" is one row (the list it reports), not every list.
    assert.match(html, /Showing the first 1 of 60 bags\./);
  });

  test("a whole list carries no note", () => {
    assert.doesNotMatch(
      page({ bottles: [bottle()], bottlesTotal: 1 }),
      /Showing the/,
    );
  });
});

describe("ItemForm edit mode keeps the database's required rule (gap #14b)", () => {
  test("sake: Vintage and Category are not starred on edit, only Name", () => {
    const html = render(
      <ItemForm
        id="s1"
        type="SAKE"
        defaultValues={{
          name: "Dassai 45",
          description: "",
          country: "",
          attributes: {},
        }}
        onSavedHref="/sakes/s1"
      />,
    );
    const starred = [
      ...html.matchAll(/<label[^>]*>([^<]*)<span[^>]*asterisk/g),
    ].map((match) => match[1]);
    assert.deepEqual(starred, ["Name"]);
  });

  test("the form opts out of native validation, so N03's own messages show", () => {
    const html = render(
      <ItemForm
        id="s1"
        type="SAKE"
        defaultValues={{
          name: "",
          description: "",
          country: "",
          attributes: {},
        }}
        onSavedHref="/sakes/s1"
      />,
    );
    // The inputs carry `required` (Joy's FormControl); without `noValidate`
    // the browser cancels the submit before react-hook-form ever runs.
    assert.match(html, /<input[^>]*required/);
    assert.match(html, /<form[^>]*novalidate/i);
  });
});

describe("taste header: friend average once (FS-5, F-151)", () => {
  test("everyone's figure is dropped when it is the friends' own", () => {
    const same = page({
      item: {
        ...tea,
        friends: { average: 4.3, count: 3 },
        everyone: { average: 4.3, count: 3 },
      },
    });
    const header = same.slice(same.indexOf('data-testid="taste-header"'));
    assert.match(header, /aria-label="Friends 4\.3 out of 5/);
    assert.doesNotMatch(header, /aria-label="Everyone:/);
  });
});

describe("follow-ups (fix-fu-item)", () => {
  test("H5-143: Delete takes the URL's bottle when yours, else the next-up one", async () => {
    const { menuDeleteBottle } = await import("./parts/ItemMenu");
    const mine = {
      id: "b1",
      cellarId: "c",
      isOwner: true,
      openAt: null,
      emptyAt: null,
      percentageRemaining: 100,
    };
    const next = { ...mine, id: "b2" };
    assert.equal(menuDeleteBottle(mine, next)?.id, "b1");
    assert.equal(menuDeleteBottle(null, next)?.id, "b2");
    assert.equal(menuDeleteBottle(null, null), null);
    // Someone else's bottle on the URL: nothing of yours to delete there.
    assert.equal(menuDeleteBottle({ ...mine, isOwner: false }, next), null);
  });

  test("H5-145: a friend's row ends in a chevron, a row to their page", async () => {
    const { FriendRatingLink } = await import("./friends/FriendsRatingsSheet");
    const row = render(
      <ul>
        <FriendRatingLink
          row={{
            id: "u1",
            name: "Sam",
            avatarUrl: null,
            score: 4,
            href: "/users/u1",
          }}
        />
      </ul>,
    );
    assert.match(row, /href="\/users\/u1"/);
    const tail = row.slice(row.lastIndexOf("4.0") + 1);
    assert.match(tail, /<svg[^>]*lucide-chevron-right/);
  });

  test("H5-146: an unset Check in chip is named once, a set one names its value", async () => {
    const { pickerName } = await import("@/components/drink-log/LogDrinkSheet");
    assert.equal(pickerName("Where", "Where"), "Where");
    assert.equal(pickerName("Photo", "Photo"), "Photo");
    assert.equal(pickerName("Where", "Lark"), "Where: Lark");
    assert.equal(pickerName("Photo", "1 photo"), "Photo: 1 photo");
  });

  test("H5-161: the add sheet's cellar row counts bottles, never items", async () => {
    const { itemsLine } = await import("./AddToCellarActions");
    assert.equal(itemsLine(29), "29 bottles");
    assert.equal(itemsLine(1), "1 bottle");
    assert.equal(itemsLine(null), null);
  });
});
