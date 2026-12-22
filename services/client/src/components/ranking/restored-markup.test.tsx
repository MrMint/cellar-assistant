/**
 * Render tests for `/rankings` ("Top rated", Social-Lists `pin-top`, F-42):
 * Back and the title with "n rated", the type strip with its counts, and the
 * rows grouped under the owner's stars in inset cards. No scope control, no
 * kind chips, no rank numerals or crown: the board draws none.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, createRequest, Provider, ssrExchange } from "urql";
import { stripStyleBlocks } from "@/test-support/markup";
import type { RankingGridRow } from "./adapter";

mock.module("next/image", () => ({
  default: (props: { alt: string }) => (
    <span data-next-image="art" data-alt={props.alt} />
  ),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/rankings",
  useSearchParams: () => new URLSearchParams('types=["WINE"]'),
}));

const { RankingsClient, TopRatedGroups } = await import("./RankingsClient");
const { GetRankingCountsQuery } = await import("./fragments");

const connection = (totalCount: number) => ({
  __typename: "RankingsConnection",
  totalCount,
});

/** Answers GetRankingCounts for Me at once: 190 rated, no coffee. */
const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [
    ssrExchange({
      isClient: true,
      initialState: {
        [createRequest(GetRankingCountsQuery, { scope: "ME" }).key]: {
          data: JSON.stringify({
            all: connection(190),
            beer: connection(65),
            wine: connection(59),
            spirit: connection(30),
            coffee: connection(0),
            tea: connection(11),
            sake: connection(25),
          }),
        },
      },
    }),
  ],
});
const render = (node: ReactNode) =>
  stripStyleBlocks(
    renderToStaticMarkup(<Provider value={client}>{node}</Provider>),
  );

const row = (
  id: string,
  type: RankingGridRow["type"],
  score: number,
  maker?: string,
): RankingGridRow => ({
  type,
  maker,
  item: { id, itemId: id, name: `Item ${id}`, score },
});

describe("RankingsClient (pin-top)", () => {
  test("Back to Lists, the title with n rated, Whose scores, the strip; no chips", () => {
    const html = render(<RankingsClient />);
    assert.match(html, /<h1[^>]*>Top rated<\/h1>/);
    assert.match(html, /aria-label="Back to Lists"/);
    // LISTS-28: Wine is picked, so the count is the wines'.
    assert.match(html, />59 rated</);
    // Whose scores stays (FR-12, A149): one small row, Me lit by default.
    assert.match(
      html,
      /role="radiogroup"[^>]*aria-label="Whose scores"|aria-label="Whose scores"[^>]*role="radiogroup"/,
    );
    const segments = [
      ...html.matchAll(/role="radio"[^>]*>(?:<[^>]+>)*([^<]+)</g),
    ].map((m) => m[1]);
    assert.deepEqual(segments, ["Me", "Friends", "Everyone"]);
    assert.match(html, /aria-checked="true"[^>]*>(?:<[^>]+>)*Me</);
    assert.doesNotMatch(html, /data-slot="filter-chip"/);
    assert.doesNotMatch(html, /href="\/tier-lists"[^>]*aria-label="Lists"/);
    // Count over word, All first, kinds in board order, none-kinds hidden.
    const cells = [
      ...html.matchAll(
        /aria-pressed="(true|false)"[^>]*>(?:<[^>]+>)*([0-9]+)<\/span><\/span><span class="t-micro">([^<]+)</g,
      ),
    ].map((m) => `${m[2]} ${m[3]}${m[1] === "true" ? " *" : ""}`);
    assert.deepEqual(cells, [
      "190 All",
      "65 Beer",
      "59 Wine *",
      "30 Spirit",
      "11 Tea",
      "25 Sake",
    ]);
  });
});

describe("TopRatedGroups", () => {
  test("rows grouped under their stars, best first, with a count; Kind · Maker; no rank numerals", () => {
    const html = render(
      <TopRatedGroups
        rows={[
          row("a", "BEER", 5, "Quiet Barn"),
          row("b", "WINE", 4.5),
          row("c", "SPIRIT", 5, "Black Heron"),
        ]}
      />,
    );
    const heads = [
      ...html.matchAll(
        /data-slot="star-head"[^>]*><span class="tabular">([^<]+)<\/span>.*?<span class="t-cap tabular text-ink-2">(\d+)</g,
      ),
    ].map((m) => `${m[1]} ${m[2]}`);
    assert.deepEqual(heads, ["5.0 2", "4.5 1"]);
    const names = [...html.matchAll(/data-key="(\w)"/g)].map((m) => m[1]);
    assert.deepEqual(names, ["a", "c", "b"]);
    assert.match(html, />Beer · Quiet Barn</);
    assert.match(html, />Wine</);
    assert.match(html, /href="\/beers\/a"/);
    assert.doesNotMatch(html, /rank-numeral|Rank /);
    // One inset card per group.
    assert.equal(html.match(/data-slot="inset-section"/g)?.length, 2);
  });
});
