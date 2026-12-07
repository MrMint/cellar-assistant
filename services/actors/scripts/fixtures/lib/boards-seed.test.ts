/**
 * The phase 5A seed's write guards (boards-seed.ts): who `me` unfriends, whose photo and cellar a
 * FAILED onboarding may carry, and which recast mode a run is in. Pure: no stack needed.
 */

import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { recastMode } from "../stages/recast.ts";
import {
  failedOnboardingRow,
  friendsOf,
  PLACE_BRANDS,
  pickVisitedUnranked,
  TO_FINISH_DRAFTS,
  TO_FINISH_FAILED,
  VISITED_UNRANKED,
  withGuess,
} from "./boards-seed.ts";
import { PHOTOS_DIR } from "./photos.ts";

const ME = "00000000-0000-0000-0000-00000000000a";
const MAYA = "00000000-0000-0000-0000-00000000000b";
const OMAR = "00000000-0000-0000-0000-00000000000c";

describe("friendsOf", () => {
  it("names the other side of each of me's friendships, once", () => {
    expect(
      friendsOf(ME, [
        { user_id: ME, friend_id: MAYA },
        { user_id: MAYA, friend_id: ME },
        { user_id: OMAR, friend_id: ME },
      ]).sort(),
    ).toEqual([MAYA, OMAR].sort());
  });

  it("never names a friendship between two other people", () => {
    expect(friendsOf(ME, [{ user_id: MAYA, friend_id: OMAR }])).toEqual([]);
  });

  it("never names me", () => {
    expect(friendsOf(ME, [{ user_id: ME, friend_id: ME }])).toEqual([]);
  });
});

describe("failedOnboardingRow", () => {
  const ok = {
    id: "o",
    userId: ME,
    fileOwnerId: ME,
    fileId: "f",
    cellarId: "c",
    cellarOwnerId: ME,
    itemType: "WINE",
  };
  it("is FAILED, with the viewer's own photo, in the viewer's own cellar", () => {
    expect(failedOnboardingRow(ok)).toEqual({
      id: "o",
      userId: ME,
      status: "FAILED",
      itemType: "WINE",
      frontLabelImageId: "f",
      cellarId: "c",
    });
  });
  it("refuses another person's photo", () => {
    expect(() => failedOnboardingRow({ ...ok, fileOwnerId: MAYA })).toThrow(
      /viewer's own upload/,
    );
  });
  it("refuses another person's cellar", () => {
    expect(() => failedOnboardingRow({ ...ok, cellarOwnerId: MAYA })).toThrow(
      /viewer's own cellar/,
    );
  });
});

describe("recastMode", () => {
  it("is all with no flag, and each named mode with --only", () => {
    expect(recastMode([])).toBe("all");
    expect(recastMode(["--only", "unfriend"])).toBe("unfriend");
    expect(recastMode(["--only", "befriend"])).toBe("befriend");
  });
  it("refuses a mode it does not know, rather than running everything", () => {
    expect(() => recastMode(["--only", "everything"])).toThrow(
      /takes unfriend or befriend/,
    );
    expect(() => recastMode(["--only"])).toThrow();
  });
});

describe("the data", () => {
  it("drafts are named, typed and keyed once each; the failed read's photo is on disk", () => {
    const keys = TO_FINISH_DRAFTS.map((d) => d.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const d of TO_FINISH_DRAFTS) expect(d.fields.name.trim()).not.toBe("");
    expect(existsSync(`${PHOTOS_DIR}${TO_FINISH_FAILED.photo}`)).toBe(true);
  });
  it("links each place to one maker", () => {
    const places = PLACE_BRANDS.map((p) => p.place);
    expect(new Set(places).size).toBe(places.length);
  });
});

describe("the fix round's additions (F-31)", () => {
  it("picks unranked places that are not yet me's, up to three (D22)", () => {
    const candidates = ["a", "b", "c", "d", "e"].map((id) => ({
      id,
      name: id.toUpperCase(),
    }));
    expect(VISITED_UNRANKED).toBe(3);
    expect(
      pickVisitedUnranked({
        need: VISITED_UNRANKED,
        already: 0,
        candidates,
        ranked: new Set(["a"]),
        mine: new Set(["c"]),
      }).map((p) => p.id),
    ).toEqual(["b", "d", "e"]);
  });

  it("tops up rather than adding three more on a second run", () => {
    const candidates = [
      { id: "x", name: "X" },
      { id: "y", name: "Y" },
    ];
    const pick = (already: number) =>
      pickVisitedUnranked({
        need: 3,
        already,
        candidates,
        ranked: new Set(),
        mine: new Set(),
      }).length;
    expect(pick(3)).toBe(0);
    expect(pick(2)).toBe(1);
  });

  it("marks one field a guess, keeps the rest, and unconfirms it (A14)", () => {
    const out = withGuess(
      { name: "Ridge", fieldConfidence: { country: "sure" } },
      ["name", "variety"],
      "variety",
    );
    expect(out.defaults).toEqual({
      name: "Ridge",
      fieldConfidence: { country: "sure", variety: "check" },
    });
    expect(out.confirmedFields).toEqual(["name"]);
    expect(withGuess(null, [], "variety").defaults).toEqual({
      fieldConfidence: { variety: "check" },
    });
  });
});
