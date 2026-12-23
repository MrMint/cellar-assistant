/**
 * Cellars-desktop `item` (H5C-item-2, H5C-item-3): from `md` the page's
 * facts are the board's five-column card with Maker first, the verdict
 * drops the compare figures, and "Friends and everyone" is one card of two
 * rows. The pane (`wide` unset) keeps the phone's shapes at every width.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, fetchExchange, Provider } from "urql";
import { ItemFacts } from "./ItemFacts";
import { ItemReviews } from "./ItemReviews";
import { makerLink, tasteCells } from "./item-page-model";
import { TasteHeader } from "./TasteHeader";

const quiet = new Client({
  url: "http://localhost/graphql",
  exchanges: [fetchExchange],
  fetch: () => new Promise<Response>(() => {}),
});
const html = (node: ReactNode) =>
  renderToStaticMarkup(<Provider value={quiet}>{node}</Provider>);

const facts = [
  { label: "Vintage", value: "2019" },
  { label: "Style", value: "Red" },
];
const maker = makerLink({ brandId: "b1", name: "Some Maker" });

describe("desktop item sections", () => {
  test("facts: five columns and a Maker fact on the page, not the pane", () => {
    const page = renderToStaticMarkup(
      <ItemFacts
        facts={facts}
        flavorProfile={null}
        ingredients={null}
        maker={maker}
        editHref="/edit"
        wide
      />,
    );
    // R-531: five where 120 each fits, fewer in a narrow window.
    assert.match(
      page,
      /md:grid-cols-\[repeat\(auto-fill,minmax\(7\.5rem,1fr\)\)\]/,
    );
    assert.match(
      page,
      /data-slot="fact-maker"[^>]*>.*?Maker<\/dt><dd[^>]*>Some Maker</,
    );
    // The Maker and Edit rows are the phone's.
    assert.match(page, /md:hidden[^"]*"><a[^>]*href="\/makers\/b1"/);

    const pane = renderToStaticMarkup(
      <ItemFacts
        facts={facts}
        flavorProfile={null}
        ingredients={null}
        maker={maker}
        editHref="/edit"
      />,
    );
    assert.doesNotMatch(pane, /md:grid-cols-|fact-maker|md:hidden/);
  });

  test("V1-26: with only the phone's rows, no empty card from md on the page", () => {
    const none = {
      facts: [],
      flavorProfile: null,
      ingredients: null,
      maker: null,
      editHref: "/edit",
    };
    const card = /<section[^>]*class="[^"]*\bmd:hidden\b/;
    assert.match(renderToStaticMarkup(<ItemFacts {...none} wide />), card);
    assert.doesNotMatch(
      renderToStaticMarkup(<ItemFacts {...none} facts={facts} wide />),
      card,
    );
    assert.doesNotMatch(
      renderToStaticMarkup(<ItemFacts {...none} />),
      card,
      "the pane keeps its Edit row",
    );
  });

  test("the verdict leaves the compare figures to the page's lower card", () => {
    const cells = tasteCells({
      mine: 4,
      friends: { average: 3.8, count: 3 },
      everyone: { average: 4, count: 4 },
    });
    const page = renderToStaticMarkup(<TasteHeader cells={cells} wide />);
    assert.match(page, /data-slot="taste-compare" class="[^"]*md:hidden/);
    const pane = renderToStaticMarkup(<TasteHeader cells={cells} />);
    assert.doesNotMatch(pane, /md:hidden/);
  });

  test("R-540: Your rating and its date stay one line; the figures go under it if they must", () => {
    const cells = tasteCells({
      mine: 4,
      friends: { average: 3.8, count: 3 },
      everyone: { average: 4, count: 4 },
    });
    const page = renderToStaticMarkup(
      <TasteHeader cells={cells} ratedAt="2026-11-26T12:00:00Z" wide />,
    );
    assert.match(page, /data-testid="taste-header" class="[^"]*flex-wrap/);
    const you = /<a[^>]*data-cell="you"[^>]*>/.exec(page)?.[0] ?? "";
    assert.match(you, /whitespace-nowrap/);
    assert.match(you, /shrink-0/);
  });

  test("Friends and everyone: the heading and two rows from md", () => {
    const reviews = [
      {
        id: "r1",
        score: 4,
        user: { displayName: "A Friend", avatarUrl: "" },
        createdAt: "2026-01-01T00:00:00Z",
      },
    ];
    const page = html(
      <ItemReviews
        reviews={reviews}
        itemId="i1"
        type="WINE"
        everyone={{ average: 4, count: 4 }}
        friends={{ average: 3.8, count: 3 }}
        wide
      />,
    );
    assert.match(page, /Friends and everyone/);
    assert.match(page, /Friends<\/span><span[^>]*>3 ratings/);
    assert.match(page, /Everyone<\/span><span[^>]*>4 ratings/);
    assert.match(page, /3\.8/);
    // F-85 (W-b-23): the Friends row is a row like Everyone's, in ink;
    // teal is for action words, not a row's title, count and stars.
    const friendsRow = /<button[^>]*data-cell="friends"[^>]*>/.exec(page)?.[0];
    assert.ok(friendsRow, "no Friends row");
    assert.doesNotMatch(
      friendsRow,
      /(^|[ "])(text-act-ink|\[&amp;_\*\]:text-act-ink)( |")/,
    );

    const pane = html(
      <ItemReviews
        reviews={reviews}
        itemId="i1"
        type="WINE"
        everyone={{ average: 4, count: 4 }}
        friends={{ average: 3.8, count: 3 }}
      />,
    );
    assert.doesNotMatch(pane, /Friends and everyone|3 ratings/);
  });
});
