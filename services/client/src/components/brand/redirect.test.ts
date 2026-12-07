import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { brandsRedirectHref, makerHref } from "./redirect";

describe("/brands redirect (L19)", () => {
  test("no term opens the makers index", () => {
    assert.equal(brandsRedirectHref(undefined), "/makers");
    assert.equal(brandsRedirectHref("  "), "/makers");
    assert.equal(brandsRedirectHref([]), "/makers");
  });

  test("a term keeps the search redirect, with Brands", () => {
    assert.equal(
      brandsRedirectHref(["Demo Brewing", "x"]),
      "/search?in=brands&q=Demo+Brewing",
    );
  });

  test("a maker's page is /makers/<id>", () => {
    assert.equal(makerHref("b1"), "/makers/b1");
  });
});
