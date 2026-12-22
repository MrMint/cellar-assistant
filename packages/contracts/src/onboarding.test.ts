import { describe, expect, it } from "vitest";
import { draftBottleId, ONBOARDING_QUANTITY_MAX } from "./onboarding.ts";

const DRAFT = "6f1c4a52-3b0e-4b83-8a57-3f8d0f6c2d01";
const OTHER = "6f1c4a52-3b0e-4b83-9a57-3f8d0f6c2d01";

describe("draftBottleId (R-32)", () => {
  const three = (reopenCount: number) =>
    [0, 1, 2].map((n) => draftBottleId(DRAFT, reopenCount, n));

  it("three bottles get three ids, and a retry the same three", () => {
    expect(new Set(three(0)).size).toBe(3);
    expect(three(0)).toEqual(three(0));
    expect(draftBottleId(DRAFT.toUpperCase(), 0)).toBe(three(0)[0]);
  });

  it("no bottle of any count or any Undo shares an id", () => {
    const ids = [0, 1, 2, 3].flatMap((reopened) =>
      Array.from({ length: ONBOARDING_QUANTITY_MAX }, (_, n) =>
        draftBottleId(DRAFT, reopened, n),
      ),
    );
    expect(new Set(ids).size).toBe(4 * ONBOARDING_QUANTITY_MAX);
    expect(ids).not.toContain(draftBottleId(OTHER, 0));
  });

  it("is a version 8 uuid, never the draft's own", () => {
    for (const id of three(0)) {
      expect(id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      expect(id).not.toBe(DRAFT);
    }
  });
});
