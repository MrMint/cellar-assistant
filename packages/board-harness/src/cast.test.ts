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
      /the cast has no scans list/,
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

  it("reads {brand:<name>} from an exported cast's brands (FI-14)", () => {
    const exported = parseCast(
      JSON.stringify({
        ...cast,
        brands: [
          { id: "b-1", name: "Thornapple Ridge" },
          { id: "b-2", name: "Alder Cellars" },
        ],
      }),
    );
    assert.equal(
      fillPlaceholders("/makers/{brand:thornapple}", exported),
      "/makers/b-1",
    );
    assert.throws(
      () => resolvePlaceholder("brand", "Thornapple", cast),
      /the cast has no brands list/,
    );
    assert.throws(
      () => resolvePlaceholder("brand", "Oak", exported),
      /no brand named "Oak"/,
    );
  });

  it("reads {scan:latest} from an exported cast's scans (H-8)", () => {
    const exported = parseCast(
      JSON.stringify({
        ...cast,
        scans: [
          { id: "s-1", owner: "me", createdAt: "2026-11-01T10:00:00Z" },
          { id: "s-3", owner: "test", createdAt: "2026-11-03T10:00:00Z" },
          { id: "s-2", owner: "me", createdAt: "2026-11-02T10:00:00Z" },
        ],
      }),
    );
    assert.equal(
      fillPlaceholders("/scans/{scan:latest}", exported),
      "/scans/s-3",
    );
    assert.equal(resolvePlaceholder("scan", "me/latest", exported), "s-2");
    assert.throws(
      () => resolvePlaceholder("scan", "friend/latest", exported),
      /no scans owned by "friend"/,
    );
    assert.throws(
      () => resolvePlaceholder("scan", "first", exported),
      /write \{scan:latest\} or \{scan:<owner>\/latest\}/,
    );
    assert.throws(
      () =>
        resolvePlaceholder(
          "scan",
          "latest",
          parseCast(JSON.stringify({ ...cast, scans: [] })),
        ),
      /this fixture makes none/,
    );
    assert.throws(
      () => parseCast(JSON.stringify({ ...cast, scans: {} }), "c.json"),
      /c.json: scans is a list/,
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
