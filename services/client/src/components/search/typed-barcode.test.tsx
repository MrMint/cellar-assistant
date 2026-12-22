/** VI-1: a barcode typed into Search is looked up as a scanned one is. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { isValidElement } from "react";

const reads: unknown[] = [];
/** Codes a drink was saved with. */
const stored: string[] = [];
// Each unread section is logged, on purpose.
console.error = () => {};
mock.module("@/lib/api/urql-server", () => ({
  apiServerQuery: async (_query: unknown, variables: unknown) => {
    reads.push(variables);
    const { code } = variables as { code?: string };
    if (code !== undefined && stored.includes(code)) {
      return {
        barcode: { __typename: "Barcode", items: { edges: [{ node: {} }] } },
      };
    }
    // Every section unread is still the text search's answer.
    throw new Error("no server");
  },
}));
mock.module("@/lib/geo-cookie/server", () => ({
  getGeolocationFromCookie: async () => null,
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  usePathname: () => "/search",
}));

const { UniversalSearchResults } = await import("./UniversalSearchResults");
const { ServerBarcodeResults } = await import("./ServerBarcodeResults");
const { SearchSections } = await import("./SearchSections");

beforeEach(() => {
  reads.length = 0;
  stored.length = 0;
});

const search = async (query: string) => {
  const drawn = await UniversalSearchResults({ query, focus: null });
  assert.ok(isValidElement<{ code?: string }>(drawn));
  return drawn;
};

for (const [kind, typed, code] of [
  ["EAN-13", "8410123456783", "8410123456783"],
  ["UPC-A", "036000291452", "036000291452"],
  ["EAN-8", "73513537", "73513537"],
  ["UPC-E", "04252614", "04252614"],
  ["a pasted, spaced one", " 8 410123 456783 ", "8410123456783"],
] as const) {
  test(`${kind} is looked up as a barcode, and nothing is searched by name`, async () => {
    const drawn = await search(typed);
    assert.equal(drawn.type, ServerBarcodeResults);
    assert.equal(drawn.props.code, code);
    assert.equal(reads.length, 0);
  });
}

for (const typed of ["8410123456784", "20241231", "Rioja 2019"]) {
  test(`${typed} is not a barcode: searched as words`, async () => {
    assert.equal((await search(typed)).type, SearchSections);
    assert.ok(reads.length > 0);
  });
}

test("R-243: a drink saved with a mistyped number is still found by it, as stored", async () => {
  stored.push("8410123456784", "4006381 333932");
  for (const typed of ["8410123456784", "4006381 333932"]) {
    const drawn = await search(typed);
    assert.equal(drawn.type, ServerBarcodeResults);
    assert.equal(drawn.props.code, typed);
  }
});
