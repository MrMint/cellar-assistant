import { describe, expect, it } from "vitest";
import {
  DUPLICATE_CHECKED_KEY,
  duplicateCheckedOf,
  isSureMatch,
  isWhichOne,
  readDefaultsOf,
  toFinishReasonOf,
} from "./drafts.ts";

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";

const defaults = (value: Record<string, unknown>): string =>
  JSON.stringify({ name: "Demo", ...value });

const one = (confidence: unknown) => [{ type: "WINE", id: ID_A, confidence }];

describe("duplicateCheckedOf (FR-2)", () => {
  it("is true only when the stored flag is the boolean true", () => {
    expect(duplicateCheckedOf(defaults({ duplicateChecked: true }))).toBe(true);
    expect(duplicateCheckedOf({ duplicateChecked: true })).toBe(true);
    expect(duplicateCheckedOf(defaults({ duplicateChecked: false }))).toBe(
      false,
    );
    expect(duplicateCheckedOf(defaults({ duplicateChecked: "true" }))).toBe(
      false,
    );
    expect(duplicateCheckedOf(defaults({}))).toBe(false);
    expect(duplicateCheckedOf(null)).toBe(false);
    expect(duplicateCheckedOf("not json")).toBe(false);
  });

  it("is not part of the read the form sees", () => {
    expect(
      JSON.parse(
        readDefaultsOf(defaults({ [DUPLICATE_CHECKED_KEY]: true })) ?? "{}",
      ),
    ).toEqual({ name: "Demo" });
  });
});

describe("isSureMatch and To finish (FR-3)", () => {
  it("is the checked read's one candidate at 0.9 or more", () => {
    expect(
      isSureMatch(
        defaults({ duplicateChecked: true, catalogCandidates: one(0.92) }),
      ),
    ).toBe(true);
    // Name closeness, however close, is never "Is this it?".
    expect(isSureMatch(defaults({ catalogCandidates: one(1) }))).toBe(false);
    expect(
      isSureMatch(
        defaults({ duplicateChecked: true, catalogCandidates: one(0.85) }),
      ),
    ).toBe(false);
    expect(
      isSureMatch(
        defaults({
          duplicateChecked: true,
          catalogCandidates: [
            ...one(0.95),
            { type: "WINE", id: ID_B, confidence: 0.95 },
          ],
        }),
      ),
    ).toBe(false);
  });

  it("R-121: an import's one look-alike is a question; a label read's is its match", () => {
    const row = {
      status: "NEEDS_DETAILS",
      defaults: defaults({ catalogCandidates: one(0.85) }),
      detectedItemType: null,
    } as const;
    expect(isWhichOne({ ...row, source: "import" })).toBe(true);
    expect(isWhichOne({ ...row, source: "capture" })).toBe(false);
    expect(
      isWhichOne({ ...row, defaults: defaults({}), source: "import" }),
    ).toBe(false);
  });

  it("R-566: a typed or imported draft that turned a drink down, or was filed onto one, stays what it was", () => {
    const refused = {
      catalogCandidates: [],
      duplicateChecked: true,
      refusedItemIds: ["11111111-1111-4111-8111-111111111111"],
      codeGivenTo: "11111111-1111-4111-8111-111111111111",
      filedOnto: "11111111-1111-4111-8111-111111111111",
    };
    expect(readDefaultsOf(JSON.stringify(refused))).toBe("{}");
    const row = { status: "NEEDS_DETAILS", detectedItemType: null } as const;
    for (const source of ["capture", "import"] as const) {
      expect(
        toFinishReasonOf(
          { ...row, source, defaults: JSON.stringify(refused) },
          false,
        ),
      ).toBe("UNFINISHED");
    }
    // A label read that named no kind still asks for one.
    expect(
      toFinishReasonOf(
        { ...row, defaults: defaults({ ...refused, name: "Alpha" }) },
        false,
      ),
    ).toBe("UNKNOWN_KIND");
  });

  it("lists a read left at Is this it? as WHICH_ONE, open or saved", () => {
    const sure = defaults({
      duplicateChecked: true,
      catalogCandidates: one(0.92),
    });
    for (const status of ["COMPLETED", "NEEDS_DETAILS"] as const) {
      const row = { status, defaults: sure, detectedItemType: "WINE" as const };
      expect(isWhichOne(row)).toBe(true);
      expect(toFinishReasonOf(row, false)).toBe("WHICH_ONE");
    }
    // Answered (MATCHED) or never checked: not a question.
    expect(
      toFinishReasonOf(
        { status: "MATCHED", defaults: sure, detectedItemType: "WINE" },
        false,
      ),
    ).toBeNull();
    expect(
      toFinishReasonOf(
        {
          status: "COMPLETED",
          defaults: defaults({ catalogCandidates: one(1) }),
          detectedItemType: "WINE",
        },
        false,
      ),
    ).toBeNull();
  });
});
