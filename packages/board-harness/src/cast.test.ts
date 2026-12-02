// Suite for cast.ts: route placeholders resolved from a synthetic MC-cast (no owner data).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fillPlaceholders, parseCast, resolvePlaceholder } from "./cast.ts";

const cast = parseCast(
  readFileSync(new URL("../test-fixtures/cast.json", import.meta.url), "utf8"),
);

describe("placeholders from the cast", () => {
  it("resolves every kind", () => {
    assert.equal(
      fillPlaceholders(
        "/cellars/{cellar:me/Garage}/{item:alpha red}?t={tierList:Reds}&p={place:corner}&r={recipe:Spritz}&u={user:me}",
        cast,
      ),
      "/cellars/c-1/i-1?t=t-1&p=p-1&r=r-1&u=u-1",
    );
    assert.equal(resolvePlaceholder("tierList", "me/Reds", cast), "t-1");
  });

  it("matches ignoring case and curly apostrophes, else a unique prefix", () => {
    const c = {
      ...cast,
      items: [{ id: "x", type: "wine", name: "Sam's Red" }],
    };
    assert.equal(resolvePlaceholder("item", "sam’s red", c), "x");
    assert.equal(resolvePlaceholder("item", "Beta", cast), "i-2");
  });

  it("says what there is when a name matches nothing or several", () => {
    assert.throws(
      () => resolvePlaceholder("item", "Gamma", cast),
      /no item named "Gamma" \(there are "Alpha Red", "Beta White"\)/,
    );
    const twins = {
      ...cast,
      items: [...cast.items, { id: "i-3", type: "wine", name: "Alpha Rosé" }],
    };
    assert.throws(
      () => resolvePlaceholder("item", "Alpha", twins),
      /2 items match "Alpha"/,
    );
    assert.throws(
      () => resolvePlaceholder("cellar", "Garage", cast),
      /write \{cellar:<owner>\/<name>\}/,
    );
    assert.throws(
      () => resolvePlaceholder("cellar", "test/Garage", cast),
      /no cellar owned by "test"/,
    );
    assert.throws(
      () => resolvePlaceholder("scan", "latest", cast),
      /the cast lists no scans/,
    );
    assert.equal(
      resolvePlaceholder("scan", "latest", {
        ...cast,
        scans: [
          { id: "s-2", createdAt: "2" },
          { id: "s-1", createdAt: "1" },
        ],
      }),
      "s-2",
    );
  });

  it("needs a cast for any placeholder, and none for a plain route", () => {
    assert.equal(fillPlaceholders("/cellars", null), "/cellars");
    assert.throws(
      () => fillPlaceholders("/items/{item:Alpha}", null),
      /needs a cast/,
    );
    assert.throws(() => parseCast("{", "c.json"), /c.json: not JSON/);
  });
});
