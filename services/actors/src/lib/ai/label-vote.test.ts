import { ValidationError } from "@cellar-assistant/contracts";
import { describe, expect, it } from "vitest";
import type { ItemDefaultsResult } from "../item-defaults.ts";
import { voteField, voteLabelReads } from "./label-vote.ts";
import { combineLabelReads } from "./seams.ts";

const wine = (
  over: Record<string, unknown> = {},
  bag: Record<string, unknown> = {},
  fieldConfidence: Record<string, unknown> = {},
) => ({
  name: "Barons de Rothschild Sélection Prestige",
  description: "A Bordeaux.",
  brandName: "Barons de Rothschild",
  country: "FRANCE",
  confidence: 0.9,
  wine: { vintage: "2011", style: "WHITE", ...bag },
  fieldConfidence: {
    name: "sure",
    brandName: "sure",
    country: "sure",
    vintage: "sure",
    style: "sure",
    ...fieldConfidence,
  },
  ...over,
});

describe("voteField", () => {
  it("is unanimous only when every read filled the same value", () => {
    expect(voteField("style", ["RED", "RED", "RED"])).toEqual({
      value: "RED",
      unanimous: true,
    });
    expect(voteField("style", ["RED", "RED", null])).toEqual({
      value: "RED",
      unanimous: false,
    });
    expect(voteField("style", [null, undefined, ""])).toBeNull();
  });

  it("takes the majority, and the base read's value on a tie", () => {
    expect(voteField("style", ["RED", "WHITE", "WHITE"])?.value).toBe("WHITE");
    expect(voteField("style", ["RED", "WHITE", "ROSE"])?.value).toBe("RED");
  });

  it("counts a brand that contains another as the same, and numbers within rounding", () => {
    expect(
      voteField("brandName", ["Coopers", "Coopers Brewery", "Coopers"]),
    ).toEqual({ value: "Coopers", unanimous: true });
    expect(
      voteField("country", ["FRANCE", "FRANCE_X", "FRANCE"])?.unanimous,
    ).toBe(false);
    expect(
      voteField("alcoholContentPercentage", [5.2, 5.2, 5.2])?.unanimous,
    ).toBe(true);
  });
});

describe("voteLabelReads", () => {
  it("returns a single read unchanged", () => {
    const only = wine();
    expect(voteLabelReads("WINE", [only])).toBe(only);
  });

  it("keeps agreed fields and the base read's own confidence", () => {
    const voted = voteLabelReads("WINE", [wine(), wine(), wine()]);
    expect(voted).toEqual(wine());
  });

  it("corrects a lone slip by majority and marks the field check", () => {
    const voted = voteLabelReads("WINE", [
      wine({}, { style: "RED" }),
      wine(),
      wine(),
    ]);
    expect((voted.wine as Record<string, unknown>).style).toBe("WHITE");
    expect((voted.fieldConfidence as Record<string, unknown>).style).toBe(
      "check",
    );
    expect((voted.fieldConfidence as Record<string, unknown>).vintage).toBe(
      "sure",
    );
  });

  it("fills a field only some reads found, marked check", () => {
    const voted = voteLabelReads("WINE", [
      wine(),
      wine({}, { alcoholContentPercentage: 13 }),
      wine(),
    ]);
    expect(
      (voted.wine as Record<string, unknown>).alcoholContentPercentage,
    ).toBe(13);
    expect(
      (voted.fieldConfidence as Record<string, unknown>)
        .alcoholContentPercentage,
    ).toBe("check");
  });

  it("takes name and description from the base read without voting", () => {
    const voted = voteLabelReads("WINE", [
      wine(),
      wine({ name: "Other wording", description: "Other." }),
      wine({ name: "Third wording", description: "Third." }),
    ]);
    expect(voted.name).toBe(wine().name);
    expect(voted.description).toBe("A Bordeaux.");
    expect((voted.fieldConfidence as Record<string, unknown>).name).toBe(
      "sure",
    );
  });

  it("leaves a field no read filled as the base read had it", () => {
    const voted = voteLabelReads("WINE", [
      wine({ country: null }),
      wine({ country: null }),
      wine({ country: null }),
    ]);
    expect(voted.country).toBeNull();
  });
});

describe("combineLabelReads", () => {
  const read = (defaults: Record<string, unknown>): ItemDefaultsResult => ({
    defaults,
    raw: JSON.stringify(defaults),
    model: "m",
    confidence: 0.9,
    brandName: String(defaults.brandName ?? ""),
    detectedItemType: "WINE",
  });
  const ok = (v: ItemDefaultsResult) =>
    ({ status: "fulfilled", value: v }) as const;
  const no = (reason: unknown) => ({ status: "rejected", reason }) as const;
  const refusal = () => new ValidationError("no label", "NOTHING_READ");

  it("votes over the reads that read the label", () => {
    const result = combineLabelReads("WINE", [
      ok(
        read(
          wine(
            { brandName: "Barons de Rothschild (Lafite)" },
            { style: "RED" },
          ),
        ),
      ),
      ok(read(wine())),
      ok(read(wine())),
    ]);
    expect((result.defaults.wine as Record<string, unknown>).style).toBe(
      "WHITE",
    );
    expect(result.brandName).toBe("Barons de Rothschild (Lafite)");
    expect(result.raw).toContain("(Lafite)");
  });

  it("refuses when most reads refused, whatever the other read invented", () => {
    const first = refusal();
    expect(() =>
      combineLabelReads("WINE", [ok(read(wine())), no(first), no(refusal())]),
    ).toThrow(first);
  });

  it("reads the label when one read refused and two read it", () => {
    const result = combineLabelReads("WINE", [
      no(refusal()),
      ok(read(wine())),
      ok(read(wine())),
    ]);
    expect(result.defaults.brandName).toBe("Barons de Rothschild");
  });

  it("ignores a failed read, and surfaces a failure only when every read failed", () => {
    const outage = new Error("503");
    const result = combineLabelReads("WINE", [
      no(outage),
      ok(read(wine({}, { style: "RED" }))),
      ok(read(wine())),
    ]);
    expect(
      (result.defaults.fieldConfidence as Record<string, unknown>).style,
    ).toBe("check");
    expect(() =>
      combineLabelReads("WINE", [
        no(outage),
        no(new Error("x")),
        no(new Error("y")),
      ]),
    ).toThrow(outage);
  });

  it("returns another kind's verdict when most reads found one", () => {
    const beer: ItemDefaultsResult = {
      defaults: {},
      raw: "{}",
      model: "m",
      confidence: 0,
      brandName: null,
      detectedItemType: "BEER",
    };
    const result = combineLabelReads("WINE", [
      ok(read(wine())),
      ok(beer),
      ok(beer),
    ]);
    expect(result.detectedItemType).toBe("BEER");
    expect(result.defaults).toEqual({});
  });
});
