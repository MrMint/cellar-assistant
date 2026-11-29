/**
 * The proxy's 404 decisions (`proxy-status.ts`): which requests are page
 * loads, how an API answer becomes found / gone / unknown (fail open), which
 * paths name a share or an invite, and the URL-only `/add/<type>` rewrite
 * through the real `src/proxy.ts`. The API-backed checks are exercised
 * end to end by the e2e suite (00-routes, m06-share).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { NextRequest } from "next/server";
import { proxy } from "../../proxy.ts";
import {
  inviteTokenOf,
  isDocumentRequest,
  shareTargetOfPublicPath,
  UNAVAILABLE,
  verdict,
} from "./proxy-status.ts";

const ID = "0b9b2c8e-7a51-4f3e-9d4c-2f1a6e8b3c7d";
const ORIGIN = "http://localhost:3000";
const HTML = "text/html,application/xhtml+xml,*/*;q=0.8";

describe("a page load, not a navigation", () => {
  test("a GET that asks for HTML is one", () => {
    assert.equal(isDocumentRequest(new Headers({ accept: HTML }), "GET"), true);
  });
  test("a client navigation, a prefetch, a POST or a non-HTML read is not", () => {
    assert.equal(
      isDocumentRequest(new Headers({ accept: HTML, rsc: "1" }), "GET"),
      false,
    );
    assert.equal(
      isDocumentRequest(
        new Headers({ accept: HTML, "next-router-prefetch": "1" }),
        "GET",
      ),
      false,
    );
    assert.equal(
      isDocumentRequest(new Headers({ accept: HTML }), "POST"),
      false,
    );
    assert.equal(
      isDocumentRequest(new Headers({ accept: "*/*" }), "GET"),
      false,
    );
  });
});

describe("the API's answer", () => {
  test("the success type is found, NOT_FOUND is gone, anything else is unknown", () => {
    assert.equal(
      verdict({ __typename: "SharedTierList" }, "SharedTierList"),
      true,
    );
    assert.equal(
      verdict(
        { __typename: "NotFoundError", code: "NOT_FOUND" },
        "SharedTierList",
      ),
      false,
    );
    // Fails open: an outage or another error never becomes a 404.
    assert.equal(
      verdict(
        { __typename: "RateLimitedError", code: "RATE_LIMITED" },
        "SharedTierList",
      ),
      null,
    );
    assert.equal(verdict(null, "SharedTierList"), null);
    assert.equal(verdict(undefined, "SharedTierList"), null);
  });
});

describe("paths", () => {
  test("each public share page names its target", () => {
    assert.deepEqual(shareTargetOfPublicPath(`/share/tier-lists/${ID}`), {
      kind: "tier-list",
      id: ID,
    });
    assert.deepEqual(shareTargetOfPublicPath(`/share/recipes/${ID}/`), {
      kind: "recipe",
      id: ID,
    });
    assert.deepEqual(shareTargetOfPublicPath(`/share/items/wines/${ID}`), {
      kind: "item",
      type: "WINE",
      id: ID,
    });
  });
  test("the not-found page, an OG image and an unknown segment name nothing", () => {
    assert.equal(shareTargetOfPublicPath(UNAVAILABLE.share), null);
    assert.equal(
      shareTargetOfPublicPath(`/share/tier-lists/${ID}/opengraph-image`),
      null,
    );
    assert.equal(shareTargetOfPublicPath(`/share/items/ciders/${ID}`), null);
  });
  test("an invite path carries its token, except the not-found page's own", () => {
    assert.equal(inviteTokenOf("/invite/abc%20def"), "abc def");
    assert.equal(inviteTokenOf(UNAVAILABLE.invite), null);
    assert.equal(inviteTokenOf("/invite/a/b"), null);
  });
});

describe("/add/<type> through the proxy", () => {
  const load = (path: string, headers: Record<string, string>) =>
    proxy(
      new NextRequest(`${ORIGIN}${path}`, {
        headers: {
          accept: HTML,
          cookie: "better-auth.session_token=t; cellar.session_checked=1",
          ...headers,
        },
      }),
    );
  const rewriteOf = (response: Response) =>
    response.headers.get("x-middleware-rewrite");

  test("an unknown type's page load is served the 404 page, URL kept", async () => {
    const response = await load("/add/wine", {});
    assert.equal(rewriteOf(response), `${ORIGIN}${UNAVAILABLE.addItem}`);
    assert.equal(response.headers.get("location"), null);
  });
  test("a known type, and a client navigation to an unknown one, pass", async () => {
    assert.equal(rewriteOf(await load("/add/wines", {})), null);
    assert.equal(rewriteOf(await load("/add/wine", { rsc: "1" })), null);
  });
});
