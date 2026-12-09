// The drafts stage's WHICH_ONE read (MC-whichone, L66): its stored defaults are what
// `ItemOnboardingActor` writes for a read that matched several items, so To finish lists it as
// `Which one?` and `ItemOnboarding.candidates` answers both tequilas.
import {
  CATALOG_CANDIDATES_KEY,
  isWhichOne,
  readDefaultsOf,
  storedCandidatesOf,
  toFinishReasonOf,
} from "@cellar-assistant/contracts";
import { describe, expect, it } from "vitest";
import { WHICH_ONE, whichOneDefaults } from "./drafts.ts";

const IDS = [
  "0b1e2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
];

describe("drafts stage · WHICH_ONE", () => {
  it("stores two look-alikes of one kind, the way the actor does", () => {
    const defaults = whichOneDefaults(IDS);
    expect(storedCandidatesOf(defaults)).toEqual([
      { item: { type: "SPIRIT", id: IDS[0] }, confidence: 0.82 },
      { item: { type: "SPIRIT", id: IDS[1] }, confidence: 0.74 },
    ]);
  });

  it("is a Which one? row once completed, and the form never sees the candidates", () => {
    const defaults = JSON.stringify(whichOneDefaults(IDS));
    expect(isWhichOne({ status: "COMPLETED", defaults })).toBe(true);
    expect(
      toFinishReasonOf(
        { status: "COMPLETED", defaults, detectedItemType: null },
        false,
      ),
    ).toBe("WHICH_ONE");
    const read = JSON.parse(readDefaultsOf(defaults) ?? "{}");
    expect(read).not.toHaveProperty(CATALOG_CANDIDATES_KEY);
    expect(read.brandName).toBe(WHICH_ONE.read.brandName);
  });

  it("names two to four candidates, so it is WHICH_ONE and not the sure path", () => {
    expect(WHICH_ONE.candidates.length).toBeGreaterThanOrEqual(2);
    expect(WHICH_ONE.candidates.length).toBeLessThanOrEqual(4);
    expect(WHICH_ONE.email).not.toBe(WHICH_ONE.adder);
  });
});
