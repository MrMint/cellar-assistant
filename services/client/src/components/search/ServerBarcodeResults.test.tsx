/** The number and the way out of a barcode search, as printed (VF-15, VF-16). */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { stripStyleBlocks, stripTags } from "@/test-support/markup";

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  usePathname: () => "/search",
}));
mock.module("next/image", () => ({
  default: (props: { alt: string }) => (
    <span data-next-image="art" data-alt={props.alt} />
  ),
}));

let answer: unknown = null;
mock.module("@/lib/api/urql-server", () => ({
  apiServerQuery: async () => {
    if (answer instanceof Error) throw answer;
    return { barcode: answer };
  },
}));

const { ServerBarcodeResults } = await import("./ServerBarcodeResults");

const html = async (code: string) =>
  stripStyleBlocks(
    renderToStaticMarkup((await ServerBarcodeResults({ code })) as ReactNode),
  );

const beer = {
  __typename: "Beer",
  id: "b0",
  type: "BEER",
  name: "Hazy Pale",
  isFavorite: false,
  favoriteCount: 0,
  myReview: null,
  score: null,
  images: { edges: [] },
  brands: { edges: [] },
  vintage: null,
  style: "IPA",
};

describe("ServerBarcodeResults", () => {
  test("VF-15: an EAN-8 with no match keeps its 8 digits", async () => {
    answer = {
      __typename: "NotFoundError",
      code: "NOT_FOUND",
      message: "none",
    };
    assert.match(
      stripTags(await html("73513537"), " "),
      /(^|\D)73513537(\D|$)/,
    );
  });

  test("VF-16: Not this one? keeps the button's side padding", async () => {
    answer = {
      __typename: "Barcode",
      items: {
        totalCount: null,
        pageInfo: { hasNextPage: false },
        edges: [{ node: beer }],
      },
    };
    const link = /<a[^>]*>\s*Not this one\?/.exec(await html("73513537"))?.[0];
    assert.ok(link);
    assert.doesNotMatch(link, /\bpx-0\b/);
    assert.match(link, /\bpx-\d/);
  });
});
