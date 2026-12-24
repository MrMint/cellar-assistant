import { describe, expect, it } from "vitest";
import {
  DRAFT_KINDS,
  DRAFT_NEEDS,
  draftNeedOf,
  fieldsOf,
  importNeedOf,
  isItemYear,
  needsOf,
} from "./draft-needs.ts";
import {
  CATALOG_CANDIDATES_KEY,
  CHOSEN_ITEM_TYPE_KEY,
  DUPLICATE_CHECKED_KEY,
  readDefaultsOf,
  toFinishReasonOf,
  UNKNOWN_KIND_KEY,
} from "./drafts.ts";
import {
  ITEM_ATTRIBUTE_KEY,
  ITEM_TYPES,
  requireItemAttributes,
} from "./items.ts";
import type { ItemOnboardingDto } from "./onboarding.ts";

const PHOTO = "44444444-4444-4444-8444-444444444444";
const WINE = {
  name: "Hillside",
  attributes: { style: "RED", vintage: "2019" },
};

/** A typed wine that is ready; each case takes something from it. */
const draft = (
  over: Partial<ItemOnboardingDto> & { fields?: unknown; read?: unknown } = {},
): ItemOnboardingDto => {
  const { fields = WINE, read = null, ...rest } = over;
  return {
    id: "11111111-1111-4111-8111-111111111111",
    userId: "22222222-2222-4222-8222-222222222222",
    status: "NEEDS_DETAILS",
    itemType: "WINE",
    barcode: null,
    barcodeType: null,
    frontLabelImageId: null,
    backLabelImageId: null,
    defaults: read === null ? null : JSON.stringify(read),
    rawDefaults: null,
    detectedItemType: null,
    aiModel: null,
    confidence: null,
    lastReprocessResult: null,
    readFailure: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    cellarId: "33333333-3333-4333-8333-333333333333",
    confirmedFields: [],
    vintageAnswer: "VINTAGE",
    displayName: "Hillside",
    displayMaker: null,
    imageId: null,
    draftFields: fields === null ? null : JSON.stringify(fields),
    reopenCount: 0,
    source: "capture",
    quantity: 1,
    noCellar: false,
    placeId: null,
    photoTakenAt: null,
    ...rest,
  };
};

const candidates = (...confidences: number[]) =>
  confidences.map((confidence, n) => ({
    type: "WINE",
    id: `5555555${n}-5555-4555-8555-555555555555`,
    confidence,
  }));
const photo = { frontLabelImageId: PHOTO, imageId: PHOTO } as const;

describe("what no drink may have (R-337)", () => {
  const LONG = "x".repeat(201);
  const wine = (name: string, vintage: string) => ({
    name,
    attributes: { style: "RED", vintage },
  });
  it.each([
    ["a year to come", draft({ fields: wine("A", "2091-01-01") }), "NO_YEAR"],
    ["one before 1700", draft({ fields: wine("A", "1699") }), "NO_YEAR"],
    ["the oldest there is", draft({ fields: wine("A", "1700-01-01") }), null],
    [
      "a beer's",
      draft({
        itemType: "BEER",
        fields: { name: "A", attributes: { vintage: "2091-01-01" } },
      }),
      "NO_YEAR",
    ],
    [
      "a sake's",
      draft({
        itemType: "SAKE",
        fields: { name: "A", attributes: { vintageYear: 2091 } },
      }),
      "NO_YEAR",
    ],
    [
      "one left beside No vintage",
      draft({
        fields: wine("A", "2091-01-01"),
        vintageAnswer: "NON_VINTAGE",
      }),
      null,
    ],
    ["a long name", draft({ fields: wine(LONG, "2019") }), "CHECK_NAME"],
    ["the longest name", draft({ fields: wine(LONG.slice(1), "2019") }), null],
  ] as const)("%s", (_, given, need) => {
    expect(draftNeedOf(given)).toBe(need);
  });

  it("knows this year, and not the next", () => {
    const year = new Date().getUTCFullYear();
    expect(isItemYear(year)).toBe(true);
    expect(isItemYear(year + 2)).toBe(false);
  });
});

describe("importNeedOf", () => {
  const row = {
    itemType: "WINE",
    name: "Hillside",
    vintage: 2019,
    style: "RED",
  } as const;
  it.each([
    ["everything there", row, null],
    ["the catalog's", { ...row, itemId: PHOTO, style: null }, null],
    ["one asked about", { ...row, askWhichOne: true }, "SEVERAL_MATCHES"],
    ["no name", { ...row, name: null }, "NO_NAME"],
    ["a long one", { ...row, name: "x".repeat(201) }, "CHECK_NAME"],
    ["no kind", { ...row, itemType: null }, "NO_KIND"],
    ["no style", { ...row, style: null }, "NO_KIND"],
    ["no year", { ...row, vintage: null }, "NO_YEAR"],
    ["none said", { ...row, vintage: null, nonVintage: true }, null],
    ["a year to come", { ...row, vintage: 2091 }, "NO_YEAR"],
    ["a beer to come", { ...row, itemType: "BEER", vintage: 2091 }, "NO_YEAR"],
    ["a beer with no year", { ...row, itemType: "BEER", vintage: null }, null],
    [
      "a tea, which keeps none",
      { ...row, itemType: "TEA", vintage: 2091 },
      null,
    ],
  ] as const)("%s", (_, given, need) => {
    expect(importNeedOf(given)).toBe(need);
  });
});

describe("draftNeedOf", () => {
  it.each([
    ["everything there", draft(), null],
    [
      "no vintage, answered",
      draft({
        fields: { name: "x", attributes: { style: "RED" } },
        vintageAnswer: "NON_VINTAGE",
      }),
      null,
    ],
    ["set to no cellar (D7)", draft({ cellarId: null, noCellar: true }), null],
    ["filed already", draft({ status: "CONFIRMED", fields: null }), null],
    [
      "a failed read, whoever failed (LB15)",
      draft({ status: "FAILED", fields: null, readFailure: "READER" }),
      "PHOTO",
    ],
    [
      "several matches, before no name",
      draft({
        fields: {},
        read: { [CATALOG_CANDIDATES_KEY]: candidates(0.7, 0.6) },
      }),
      "SEVERAL_MATCHES",
    ],
    [
      "a sure match",
      draft({
        read: {
          [CATALOG_CANDIDATES_KEY]: candidates(0.95),
          [DUPLICATE_CHECKED_KEY]: true,
        },
      }),
      "SEVERAL_MATCHES",
    ],
    [
      "an import's one match (D3)",
      draft({
        source: "import",
        read: { [CATALOG_CANDIDATES_KEY]: candidates(0.5) },
      }),
      "SEVERAL_MATCHES",
    ],
    [
      "a label's one unsure match (D3)",
      draft({ read: { [CATALOG_CANDIDATES_KEY]: candidates(0.5) } }),
      null,
    ],
    [
      "no name, before no kind",
      draft({ fields: {}, displayName: null }),
      "NO_NAME",
    ],
    [
      "a cleared name, whatever the read said",
      draft({ ...photo, fields: { name: " " }, read: { name: "x" } }),
      "NO_NAME",
    ],
    ["a read nobody saved", draft({ ...photo, fields: null }), "CHECK_NAME"],
    ["a read name nobody confirmed (LB10)", draft(photo), "CHECK_NAME"],
    [
      "a back label counts as a photo",
      draft({ backLabelImageId: PHOTO }),
      "CHECK_NAME",
    ],
    [
      "a read name confirmed",
      draft({ ...photo, confirmedFields: ["name"] }),
      null,
    ],
    ["an imported name (D4)", draft({ ...photo, source: "import" }), null],
    [
      "no style, before no year",
      draft({ fields: { name: "x" }, vintageAnswer: "UNANSWERED" }),
      "NO_KIND",
    ],
    ["a read that named no kind", draft({ read: { name: "x" } }), "NO_KIND"],
    [
      "and its kind chosen",
      draft({ read: { name: "x", [CHOSEN_ITEM_TYPE_KEY]: "WINE" } }),
      null,
    ],
    [
      "an imported row of no kind (D13)",
      draft({ source: "import", read: { [UNKNOWN_KIND_KEY]: true } }),
      "NO_KIND",
    ],
    [
      "and its kind chosen",
      draft({
        source: "import",
        read: { [UNKNOWN_KIND_KEY]: true, [CHOSEN_ITEM_TYPE_KEY]: "WINE" },
      }),
      null,
    ],
    [
      "no year, before no cellar",
      draft({ cellarId: null, vintageAnswer: "UNANSWERED" }),
      "NO_YEAR",
    ],
    [
      "a year said and not there",
      draft({ fields: { name: "x", attributes: { style: "RED" } } }),
      "NO_YEAR",
    ],
    ["a cellar nobody chose", draft({ cellarId: null }), "NO_CELLAR"],
  ] as const)("%s", (_case, row, need) => {
    expect(draftNeedOf(row)).toBe(need);
  });

  it("answers every need there is", () => {
    // The order chips are drawn in is the order they apply in.
    expect(DRAFT_NEEDS.indexOf("CHECK_NAME")).toBeLessThan(
      DRAFT_NEEDS.indexOf("NO_KIND"),
    );
    expect(DRAFT_NEEDS.at(-1)).toBe("NO_CELLAR");
  });

  it("is ready exactly when the server's floor would take it", () => {
    for (const itemType of ITEM_TYPES) {
      const { styleKey } = DRAFT_KINDS[itemType];
      for (const name of ["x", ""]) {
        for (const style of [undefined, "", "RED"]) {
          for (const vintageAnswer of [
            "VINTAGE",
            "NON_VINTAGE",
            "UNANSWERED",
          ] as const) {
            const attributes = {
              [styleKey]: style,
              ...(vintageAnswer === "VINTAGE" ? { vintage: "2019-01-01" } : {}),
            };
            const row = draft({
              itemType,
              vintageAnswer,
              fields: { name, attributes },
            });
            const floor = () => {
              if (name === "") throw new Error("no name");
              requireItemAttributes(itemType, {
                name,
                [ITEM_ATTRIBUTE_KEY[itemType]]: {
                  ...attributes,
                  ...(vintageAnswer === "NON_VINTAGE" ? { vintage: null } : {}),
                },
              });
            };
            const label = JSON.stringify({
              itemType,
              name,
              style,
              vintageAnswer,
            });
            if (draftNeedOf(row) === null) expect(floor, label).not.toThrow();
            else expect(floor, label).toThrow();
          }
        }
      }
    }
  });
});

describe("the row's own fields", () => {
  it("keeps only what the shape allows", () => {
    expect(fieldsOf({ name: "x", country: 3, attributes: [] })).toEqual({
      name: "x",
    });
    expect(fieldsOf("x")).toEqual({});
    expect(needsOf("WINE", {}, "UNANSWERED")).toEqual([
      "name",
      "style",
      "vintage",
    ]);
  });

  it("an unknown kind is no part of the read, and old clients see UNFINISHED", () => {
    const row = draft({ source: "import", read: { [UNKNOWN_KIND_KEY]: true } });
    expect(toFinishReasonOf(row, false)).toBe("UNFINISHED");
    expect(readDefaultsOf(row.defaults)).toBe("{}");
  });
});
