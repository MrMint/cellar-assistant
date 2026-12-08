/**
 * An elsewhere row's meta (H5-78; Cellars-Shelves `elsewhere`): the rating,
 * then the subtitle, parted by the line's gap. Never a " · " that starts the
 * line when the rating is read as an image.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { stripTags } from "@/test-support/markup";

let answer: unknown = null;
mock.module("@/lib/api/urql-server", () => ({
  apiServerQuery: async () => answer,
}));

const { CellarSearchElsewhere, ElsewhereMeta } = await import(
  "./CellarSearchElsewhere"
);

describe("CellarSearchElsewhere rows (FI2-23 3, H5-160)", () => {
  test("each cellar's rows sit on a filled card, not an outlined one", async () => {
    answer = {
      cellarSearchElsewhere: {
        __typename: "CellarSearchElsewhereConnection",
        edges: [
          {
            node: {
              cellar: { id: "c-2", name: "Fridge" },
              group: {
                count: 1,
                openCount: 0,
                match: "NAME",
                lead: {
                  id: "b-1",
                  item: { id: "i-1", type: "BEER", name: "Demo Amber" },
                },
              },
            },
          },
        ],
      },
    };
    const node = await CellarSearchElsewhere({
      cellarId: "c-1",
      search: "amber",
    });
    const out = renderToStaticMarkup(node);
    // The board's `.rows`: card fill, 8 px corners, hairlines, no border
    // (the same panel as the Finished diary).
    const card = out.match(
      /data-slot="cellar-search-elsewhere-group"[\s\S]*?<div class="([^"]*bg-card[^"]*)"/,
    );
    assert.ok(card, "the rows have a card");
    const classes = card[1].split(" ");
    assert.ok(classes.includes("rounded-lg"));
    assert.ok(classes.includes("divide-y"));
    assert.ok(!classes.includes("border"), "no outline round the rows");
    assert.match(out, />Demo Amber</);
  });
});

/** The line as read with the rating image left out. */
const shownText = (html: string) =>
  stripTags(html.replace(/<span role="img"[\s\S]*?<\/svg><\/span>/, ""));

describe("CellarSearchElsewhere row meta", () => {
  test("rated: no dot between the rating and the subtitle", () => {
    const out = renderToStaticMarkup(
      <ElsewhereMeta mine={4.5} meta="Demo Brewing · Amber" />,
    );
    assert.match(out, /aria-label="Your rating: /);
    assert.equal(shownText(out), "Demo Brewing · Amber");
    assert.doesNotMatch(out, /> · </);
  });

  test("unrated: the subtitle alone", () => {
    const out = renderToStaticMarkup(
      <ElsewhereMeta mine={null} meta="Demo Brewing" />,
    );
    assert.doesNotMatch(out, /role="img"/);
    assert.equal(shownText(out), "Demo Brewing");
  });
});
