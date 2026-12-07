/**
 * `/makers` as the board draws it (FI-11, L39): a "Search makers" field, the
 * count line naming the order, and each row led by a round two-letter
 * monogram.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";
import { stripStyleBlocks, textOf } from "@/test-support/markup";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, back: () => {} }),
  usePathname: () => "/makers",
  useSearchParams: () => new URLSearchParams(),
}));

const { MakersList } = await import("./MakersList");
const { makerRowFromCard } = await import("./makers");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
const render = (node: ReactNode) =>
  stripStyleBlocks(
    renderToStaticMarkup(<Provider value={client}>{node}</Provider>),
  );

const row = (id: string, name: string, itemCount: number) =>
  makerRowFromCard({
    __typename: "Brand",
    id,
    name,
    brandType: "winery",
    firstItemType: "WINE",
    description: null,
    logoUrl: null,
    parentBrandId: null,
    itemCount,
  } as never);

describe("MakersList", () => {
  test("a search field, the order named, two-letter monograms", () => {
    const html = render(
      <MakersList
        initialPage={{
          rows: [row("b1", "Ridge Vineyards", 3), row("b2", "Krug", 0)],
          endCursor: null,
          hasNextPage: false,
          totalCount: 2,
        }}
      />,
    );
    const text = textOf(html);
    assert.match(html, /placeholder="Search makers"/);
    assert.match(html, /aria-label="Search makers"/);
    assert.match(text, /2 makers · most items first/);
    assert.doesNotMatch(text, /A to Z/);
    assert.match(html, /data-slot="maker-mark"[^>]*>RV</);
    assert.match(html, /data-slot="maker-mark"[^>]*>K</);
    assert.match(text, /Winery · 3 wines/);
    assert.match(text, /Winery · No bottles yet/);
    assert.doesNotMatch(text, /0 items/);
  });
});
