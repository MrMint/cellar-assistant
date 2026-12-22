/**
 * The proxy's URL-only 404 for `/add/<type>` (D24): an unknown type is
 * served the unavailable page, and `/add/import`, a real page (J-44) that
 * sits beside the types, is not.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { NextRequest } from "next/server";
import { REQUEST_PATH_HEADER } from "./lib/auth/request-path";
import { UNAVAILABLE } from "./lib/share/proxy-status";
import { proxy } from "./proxy";
import { withReturnTo } from "./utilities/sanitize-return-to";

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

describe("proxy · a signed-out server action (H-124)", () => {
  const stamped = async (path: string, headers: Record<string, string> = {}) =>
    (
      await proxy(
        new NextRequest(`http://localhost:3000${path}`, {
          method: "POST",
          headers: { "next-action": "abc", ...headers },
          body: JSON.stringify(["what I typed"]),
        }),
      )
    ).headers.get(`x-middleware-request-${REQUEST_PATH_HEADER}`);

  test("carries the page it was sent from, and nothing typed", async () => {
    const path = await stamped("/cellars/abc/items?sort=name");
    assert.equal(path, "/cellars/abc/items?sort=name");
    assert.equal(
      withReturnTo("/sign-in", path),
      "/sign-in?returnTo=%2Fcellars%2Fabc%2Fitems%3Fsort%3Dname",
    );
  });

  test("a forged path is overwritten, and another site's is never kept", async () => {
    assert.equal(
      await stamped("/me", { [REQUEST_PATH_HEADER]: "https://evil.example/" }),
      "/me",
    );
    assert.equal(
      withReturnTo("/sign-in", await stamped("//evil.example/x")),
      "/sign-in",
    );
  });
});
