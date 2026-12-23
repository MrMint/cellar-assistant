/**
 * F-50 (WALK-A-14): from md the search words live in the header's field and
 * the page's own field is hidden, so an empty desk `/search` drew nothing.
 * The empty search now carries a desk-only landing: where to type, with
 * Photo and Scan. A query, a token or a scoped search (which has its own
 * rail) draws none.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";
import { stripTags } from "@/test-support/markup";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/search",
  useSearchParams: () => new URLSearchParams(),
}));

const { ClientSearchInterface } = await import("./ClientSearchInterface");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
const render = (node: ReactNode) =>
  renderToStaticMarkup(<Provider value={client}>{node}</Provider>);

/** The landing's own markup, or null when it is not drawn. */
const landing = (html: string): string | null =>
  html.match(
    /<section[^>]*data-search-desk-landing[^>]*>[\s\S]*?<\/section>/,
  )?.[0] ?? null;

describe("ClientSearchInterface, the empty desk search (F-50)", () => {
  test("an empty search says where to type and offers Scan, from md only", () => {
    const html = render(<ClientSearchInterface urlQuery={null} />);
    const section = landing(html);
    assert.ok(section, "an empty search draws the desk landing");
    assert.match(section, /class="[^"]*\bhidden\b[^"]*\bmd:flex\b/);
    assert.match(stripTags(section), /search field above/);
    assert.match(stripTags(section), /Scan/);
  });

  test("R-542: under 360 px Scan gives the field room for its word", () => {
    const html = render(<ClientSearchInterface urlQuery={null} />);
    const scan = /<button[^>]*aria-label="Scan a barcode"[^>]*>/.exec(html);
    assert.match(scan?.[0] ?? "", /max-\[359px\]:w-12/);
  });

  test("a query, a token or a scope draws no landing", () => {
    assert.equal(
      landing(render(<ClientSearchInterface urlQuery="barolo" />)),
      null,
    );
    assert.equal(
      landing(
        render(<ClientSearchInterface urlQuery={null} token="barcode" />),
      ),
      null,
    );
    assert.equal(
      landing(render(<ClientSearchInterface urlQuery={null} scope="places" />)),
      null,
    );
  });
});
