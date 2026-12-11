/**
 * The proxy's URL-only 404 for `/add/<type>` (D24): an unknown type is
 * served the unavailable page, and `/add/import`, a real page (J-44) that
 * sits beside the types, is not.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { NextRequest } from "next/server";
import { UNAVAILABLE } from "./lib/share/proxy-status";
import { proxy } from "./proxy";

const page = (path: string) =>
  new NextRequest(`http://localhost:3000${path}`, {
    headers: {
      accept: "text/html",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
    },
  });

const rewrittenTo = async (path: string): Promise<string | null> => {
  const response = await proxy(page(path));
  const target = response.headers.get("x-middleware-rewrite");
  return target === null ? null : new URL(target).pathname;
};

describe("proxy · /add/<type>", () => {
  test("an unknown type is served the unavailable page", async () => {
    assert.equal(await rewrittenTo("/add/lemonade"), UNAVAILABLE.addItem);
  });

  test("a real type is not", async () => {
    assert.notEqual(await rewrittenTo("/add/wines"), UNAVAILABLE.addItem);
  });

  test("/add/import is a page, not an unknown type", async () => {
    assert.notEqual(await rewrittenTo("/add/import"), UNAVAILABLE.addItem);
    assert.notEqual(
      await rewrittenTo("/add/import?mode=type"),
      UNAVAILABLE.addItem,
    );
  });
});
