/**
 * X12 — universal search's markup: three rows a section with See all, the
 * opened section with its way back, one empty state for nothing at all, and
 * the line that says the deployment matches names only.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("urql", () => ({
  useMutation: () => [{ fetching: false }, async () => ({})],
  useQuery: () => [{ fetching: false }],
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  usePathname: () => "/search",
}));

const { SearchSections } = await import("./SearchSections");
const { ADD_FRIEND_SETTLED, addFriendOutcome } =
  await import("./AddFriendButton");
const { textOf } = await import("@/test-support/markup");

type Model = import("./universal-search").SectionModel;

const rows = (prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => ({
    key: `${prefix}${i}`,
    title: `${prefix} ${i}`,
    href: `/x/${prefix}${i}`,
    thumb: { kind: "icon" as const, icon: "brand" as const },
  }));

const items: Model = {
  section: "items",
  label: "Items",
  rows: rows("Item", 8),
  total: 200,
  totalIsLowerBound: true,
};
const brands: Model = {
  section: "brands",
  label: "Makers",
  rows: rows("Brand", 2),
  total: 2,
  totalIsLowerBound: false,
};

describe("SearchSections", () => {
  test("three rows a kind at every width (one column, DSA-30), See all, and real totals", () => {
    const html = renderToStaticMarkup(
      <SearchSections
        query="red"
        sections={[items, brands]}
        focus={null}
        semanticSearch={true}
      />,
    );
    const text = textOf(html);
    assert.match(text, /Items\s*200\+/);
    assert.match(text, /Makers\s*2/);
    assert.match(text, /Item 2/);
    // Three rows at every width: no fourth, and nothing hidden by width.
    assert.match(text, /Item 2/);
    assert.doesNotMatch(html, /data-search-row="Item3"/);
    assert.doesNotMatch(html, /max-md:hidden/);
    assert.match(html, /href="\/search\?q=red&amp;in=items"/);
    // Two brands: nothing more to see.
    assert.doesNotMatch(html, /in=brands"[^>]*>See all/);
    assert.ok(
      html.indexOf('data-search-section="items"') <
        html.indexOf('data-search-section="brands"'),
    );
    assert.doesNotMatch(text, /names only/);
  });

  test("the scope chips: All lit, and each section that found something", () => {
    const html = renderToStaticMarkup(
      <SearchSections
        query="red"
        sections={[items, brands]}
        focus={null}
        semanticSearch={true}
      />,
    );
    const rail = html.slice(
      html.indexOf("data-search-scopes"),
      html.indexOf("</nav>"),
    );
    assert.match(rail, /aria-current="page"[^>]*>All</);
    assert.match(rail, /href="\/search\?q=red&amp;in=items"/);
    assert.match(rail, /href="\/search\?q=red&amp;in=brands"/);
    assert.doesNotMatch(rail, /in=places/);
  });

  test("says so when the deployment matches names only (D25)", () => {
    const html = renderToStaticMarkup(
      <SearchSections
        query="red"
        sections={[brands]}
        focus={null}
        semanticSearch={false}
      />,
    );
    assert.match(textOf(html), /Matching names only/);
  });

  test("an opened section shows every row, its chip lit", () => {
    const html = renderToStaticMarkup(
      <SearchSections
        query="red"
        sections={[items, brands]}
        focus="items"
        semanticSearch={true}
      />,
    );
    const text = textOf(html);
    assert.match(text, /Item 7/);
    assert.doesNotMatch(text, /Brand 0/);
    assert.match(html, /aria-current="page"[^>]*>Items</);
    assert.match(html, /href="\/search\?q=red"/);
  });

  test("FI1-15: a picked scope keeps the chips' counts and adds no empty kind", () => {
    const html = renderToStaticMarkup(
      <SearchSections
        query="red"
        sections={[items, brands]}
        focus="brands"
        semanticSearch={true}
      />,
    );
    const rail = textOf(
      html.slice(html.indexOf("data-search-scopes"), html.indexOf("</nav>")),
    ).replace(/\s+/g, " ");
    assert.match(rail, /Items\s*200\+/);
    assert.match(rail, /Makers\s*2/);
    assert.doesNotMatch(rail, /Lists|Places|Recipes|People|Cellars/);
  });

  test("opened Places offers the map", () => {
    const html = renderToStaticMarkup(
      <SearchSections
        query="gin"
        sections={[
          {
            section: "places",
            label: "Places",
            rows: rows("Place", 1),
            total: 1,
            totalIsLowerBound: false,
          },
        ]}
        focus="places"
        semanticSearch={true}
      />,
    );
    assert.match(html, /href="\/map\?search=gin"[^>]*>Map</);
  });

  test("an opened section that found nothing says so, with Search all", () => {
    const html = renderToStaticMarkup(
      <SearchSections
        query="zzz"
        sections={[]}
        focus="people"
        semanticSearch={null}
      />,
    );
    assert.match(textOf(html), /No people called “zzz”/);
    assert.match(html, /href="\/search\?q=zzz"[^>]*>Search all</);
  });

  test("a barcode's digits go to Add as a barcode, never a name (V3-10)", () => {
    const html = renderToStaticMarkup(
      <SearchSections
        query="0 12345 67890 5"
        sections={[]}
        focus={null}
        semanticSearch={true}
      />,
    );
    assert.match(textOf(html), /No drink matches barcode 0 12345 67890 5/);
    assert.match(html, /href="\/add\?mode=bottle&amp;barcode=012345678905"/);
    assert.doesNotMatch(html, /name=/);
  });

  test("R-243: a mistyped barcode says so, and isn't handed to Add to save", () => {
    const html = renderToStaticMarkup(
      <SearchSections
        query="4006381333932"
        sections={[]}
        focus={null}
        semanticSearch={true}
      />,
    );
    assert.match(textOf(html), /It doesn’t look like a barcode/);
    assert.match(html, /href="\/add\?mode=bottle"/);
    assert.doesNotMatch(html, /barcode=/);
  });

  test("nothing anywhere is one empty state with one action (KIT wording)", () => {
    const html = renderToStaticMarkup(
      <SearchSections
        query="sotol"
        sections={[]}
        focus={null}
        semanticSearch={true}
      />,
    );
    const text = textOf(html);
    // HOM-46, FI1-15: the board's words, no sub-line, "Add it" as the
    // primary; the glyph is the kit's (48 on the 96 disc), not shrunk.
    assert.match(text, /Nothing called “sotol”/);
    assert.ok(!text.includes("Not in your items"));
    assert.ok(!html.includes("size-9"));
    assert.equal(html.match(/data-slot="empty-disc"/g)?.length, 1);
    assert.match(text, /Add it/);
    assert.match(html, /href="\/add\/import\?mode=type&amp;name=sotol"/);
    assert.equal(html.match(/<a /g)?.length, 1);
  });

  test("when no search answered, it says so instead of 'Nothing matches'", () => {
    const html = renderToStaticMarkup(
      <SearchSections
        query="Copper Lantern"
        sections={[]}
        focus={null}
        semanticSearch={null}
        unanswered
      />,
    );
    const text = textOf(html);
    // Shell-Home "Search, error".
    assert.match(text, /Couldn(?:'|&#x27;)t search/);
    assert.match(text, /Check the connection, then try again\./);
    assert.doesNotMatch(text, /Nothing called/);
    assert.match(text, /Try again/);
    assert.doesNotMatch(html, /href="\/add/);

    const opened = textOf(
      renderToStaticMarkup(
        <SearchSections
          query="zzz"
          sections={[]}
          focus="people"
          semanticSearch={null}
          unanswered
        />,
      ),
    );
    assert.match(opened, /Couldn(?:'|&#x27;)t search people/);
    assert.doesNotMatch(opened, /No people called/);
  });

  test("a section that failed while others answered gets one row", () => {
    const text = textOf(
      renderToStaticMarkup(
        <SearchSections
          query="red"
          sections={[brands]}
          focus={null}
          semanticSearch={true}
          failed={["places"]}
        />,
      ),
    );
    assert.match(text, /Couldn(?:'|&#x27;)t search places/);
    assert.match(text, /Try again/);
  });

  test("F-96: a failed section with nothing elsewhere is not 'Nothing matches'", () => {
    const html = renderToStaticMarkup(
      <SearchSections
        query="sotol"
        sections={[]}
        focus={null}
        semanticSearch={true}
        failed={["items"]}
      />,
    );
    const text = textOf(html);
    assert.match(text, /Couldn(?:'|&#x27;)t search items/);
    assert.match(text, /Try again/);
    assert.doesNotMatch(text, /Nothing called/);
    assert.doesNotMatch(html, /href="\/add/);
  });

  test("F-99: See all says when it holds only the first rows of more", () => {
    const capped = textOf(
      renderToStaticMarkup(
        <SearchSections
          query="red"
          sections={[{ ...items, rows: rows("Item", 20) }]}
          focus="items"
          semanticSearch={true}
        />,
      ),
    );
    assert.match(capped, /first 20 of 200\+/);
    assert.match(capped, /To see others, add the maker, style or year/);
    assert.doesNotMatch(capped, /Show more/);
    // HOME-20: with more to load it offers them instead of the advice.
    const more = renderToStaticMarkup(
      <SearchSections
        query="red"
        sections={[{ ...items, rows: rows("Item", 20) }]}
        focus="items"
        showMore="/search?q=red&in=items&show=2"
        semanticSearch={true}
      />,
    );
    assert.match(more, /href="\/search\?q=red&amp;in=items&amp;show=2"/);
    assert.match(textOf(more), /Show more/);
    assert.doesNotMatch(textOf(more), /Add a word/);
    const whole = textOf(
      renderToStaticMarkup(
        <SearchSections
          query="red"
          sections={[brands]}
          focus="brands"
          semanticSearch={true}
        />,
      ),
    );
    assert.doesNotMatch(whole, /first \d+ of/);
  });

  test("people end in their action; a scored row shows its stars", () => {
    const html = renderToStaticMarkup(
      <SearchSections
        query="al"
        sections={[
          {
            section: "people",
            label: "People",
            total: 3,
            totalIsLowerBound: false,
            rows: [
              {
                key: "u1",
                title: "Alberta",
                thumb: { kind: "avatar", url: null, name: "Alberta" },
                person: {
                  userId: "u1",
                  name: "Alberta",
                  relation: "NONE",
                  requestId: null,
                },
              },
              {
                key: "u2",
                title: "Alonzo",
                thumb: { kind: "avatar", url: null, name: "Alonzo" },
                person: {
                  userId: "u2",
                  name: "Alonzo",
                  relation: "REQUEST_SENT",
                  requestId: "req-2",
                },
              },
              {
                key: "u3",
                title: "Alma",
                thumb: { kind: "avatar", url: null, name: "Alma" },
                person: {
                  userId: "u3",
                  name: "Alma",
                  relation: "REQUEST_RECEIVED",
                  requestId: "req-3",
                },
              },
            ],
          },
          {
            section: "items",
            label: "Items",
            total: 1,
            totalIsLowerBound: false,
            rows: [
              {
                key: "w1",
                title: "Barolo",
                href: "/wines/w1",
                thumb: { kind: "item", itemType: "WINE" },
                score: 4.5,
              },
            ],
          },
        ]}
        focus={null}
        semanticSearch={true}
      />,
    );
    const text = textOf(html);
    assert.match(html, /aria-label="Add Alberta as a friend"/);
    assert.match(text, /Add friend/);
    assert.match(text, /Request sent/);
    assert.match(text, /Cancel request/);
    assert.match(text, /Wants to be friends/);
    assert.match(text, /Accept/);
    // The stars name the score for a screen reader.
    assert.match(html, /role="img"[^>]*aria-label="[^"]*4\.5/);
  });
});

describe("phase 5B (J-33): the board's rows and chips", () => {
  test("HOM-42, WALK-24: one grouped card a kind, no outline, rows that keep inside it", () => {
    const html = renderToStaticMarkup(
      <SearchSections
        query="red"
        sections={[items]}
        focus={null}
        semanticSearch={true}
      />,
    );
    const card = html.match(/<ul data-search-section="items" class="([^"]*)"/);
    assert.ok(card, "the kind's rows are one list");
    assert.match(card[1] ?? "", /rounded-md bg-card/);
    assert.doesNotMatch(card[1] ?? "", /\bborder\b/);
    // Each row: the inset rule on its text column, min-w-0 so a long name
    // never pushes past the column, and a chevron where it opens something.
    const row = html.slice(html.indexOf('data-search-row="Item0"'));
    assert.match(row, /min-w-0 flex-1[^"]*in-\[li\+li\]:border-t/);
    assert.match(row, /lucide-chevron-right/);
  });

  test("HOM-43: a ranked place leads with its rank tile in its band's colour", () => {
    const html = renderToStaticMarkup(
      <SearchSections
        query="whiskey"
        sections={[
          {
            section: "places",
            label: "Places",
            total: 1,
            totalIsLowerBound: false,
            rows: [
              {
                key: "p1",
                title: "Corner Bar",
                description: "Whiskey bar · Milwaukee · Outstanding",
                href: "/places/p1",
                thumb: { kind: "rank", rank: 6, band: 5 },
              },
            ],
          },
        ]}
        focus={null}
        semanticSearch={true}
      />,
    );
    assert.match(
      html,
      /data-search-rank="6" data-band="5" class="[^"]*bg-band-5/,
    );
    assert.match(textOf(html), /#6/);
    assert.match(textOf(html), /Whiskey bar · Milwaukee · Outstanding/);
  });

  test("HOM-40, CEL-60: each chip counts on a phone too, and the rail scrolls from the gutter", () => {
    const html = renderToStaticMarkup(
      <SearchSections
        query="red"
        sections={[items, brands]}
        focus={null}
        semanticSearch={true}
      />,
    );
    const rail = html.slice(
      html.indexOf("data-search-scopes"),
      html.indexOf("</nav>"),
    );
    assert.match(textOf(rail), /Items\s*200\+/);
    assert.match(textOf(rail), /Makers\s*2/);
    assert.doesNotMatch(rail, /hidden[^"]*md:inline/);
    assert.match(
      html,
      /<nav[^>]*data-search-scopes[^>]*class="[^"]*scroll-px-4/,
    );
  });
});

describe("addFriendOutcome", () => {
  test("sent, where things already stand, or a real failure", () => {
    assert.equal(addFriendOutcome({ ok: true }), "sent");
    assert.equal(
      addFriendOutcome({ ok: false, reason: "FRIEND_REQUEST_ALREADY_SENT" }),
      "already-sent",
    );
    assert.equal(
      addFriendOutcome({
        ok: false,
        reason: "FRIEND_REQUEST_ALREADY_RECEIVED",
      }),
      "already-received",
    );
    assert.equal(
      addFriendOutcome({ ok: false, reason: "ALREADY_FRIENDS" }),
      "already-friends",
    );
    assert.equal(addFriendOutcome({ ok: false, reason: null }), "failed");
  });

  test("a request they sent first, or a friendship, is not called Requested", () => {
    assert.equal(ADD_FRIEND_SETTLED.sent, "Requested");
    assert.equal(ADD_FRIEND_SETTLED["already-sent"], "Requested");
    assert.equal(ADD_FRIEND_SETTLED["already-received"], "Wants to be friends");
    assert.equal(ADD_FRIEND_SETTLED["already-friends"], "Friend");
  });
});

describe("searchPlaceGlyph (F-184)", () => {
  test("a place's own category picks the map list's kind glyph, not the pin", async () => {
    const { searchPlaceGlyph } = await import("./SearchSections");
    const { Place } = await import("@/components/app/icons");
    const { placeGlyph } = await import("@/components/map/core/place-glyph");
    assert.equal(
      searchPlaceGlyph({ placeCategory: "coffee_shop" }),
      placeGlyph({ primary_category: "coffee_shop", categories: [] }),
    );
    assert.notEqual(searchPlaceGlyph({ placeCategory: "coffee_shop" }), Place);
    assert.equal(searchPlaceGlyph({}), Place);
  });
});
