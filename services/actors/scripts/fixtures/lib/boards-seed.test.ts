/**
 * The phase 5A seed's write guards (boards-seed.ts): who `me` unfriends, whose photo and cellar a
 * FAILED onboarding may carry, and which recast mode a run is in. Pure: no stack needed.
 */

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { USERS } from "../../demo-seed-data.ts";
import { recastMode } from "../stages/recast.ts";
import { fixtureId } from "./api.ts";
import {
  failedOnboardingRow,
  friendsOf,
  PLACE_BRANDS,
  rankedAmong,
  TO_FINISH_DRAFTS,
  TO_FINISH_FAILED,
  UNVISITED_PLACE,
  VISITED_UNRANKED,
  withGuess,
} from "./boards-seed.ts";
import { PHOTOS_DIR } from "./photos.ts";

describe("the untouched place (F-168 add-place-saved)", () => {
  it("is a friend's, not one of me's visited places, and full's recast seeds it", () => {
    expect(UNVISITED_PLACE.by).not.toBe("test@test.com");
    expect(USERS.map((u) => u.email)).toContain(UNVISITED_PLACE.by);
    const names = new Set<string>(VISITED_UNRANKED.map((p) => p.name));
    expect(names.has(UNVISITED_PLACE.name)).toBe(false);
    const src = readFileSync(
      fileURLToPath(new URL("../stages/recast.ts", import.meta.url)),
      "utf8",
    );
    // The cast holds only places `me` reaches, so the manifest names this one by its fixture id.
    const manifest = readFileSync(
      fileURLToPath(
        new URL(
          "../../../../../docs/design/boards/manifest.json",
          import.meta.url,
        ),
      ),
      "utf8",
    );
    expect(manifest).toContain(`/places/${fixtureId(UNVISITED_PLACE.key)}"`);
    // recast's own places are made by `me`: a shared name or key would be touched already.
    expect(src).not.toContain(UNVISITED_PLACE.name);
    expect(src).not.toContain(`"${UNVISITED_PLACE.key}"`);
    const main = src.slice(src.indexOf("async function main()"));
    expect(main.slice(main.indexOf("const me = await userIdFor"))).toMatch(
      /seedUnvisitedPlace\(ME\)/,
    );
  });
});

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
      /takes unfriend, befriend/,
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
  it("names three distinct new places, each with an address (D22)", () => {
    expect(VISITED_UNRANKED).toHaveLength(3);
    expect(new Set(VISITED_UNRANKED.map((p) => p.name)).size).toBe(3);
    expect(new Set(VISITED_UNRANKED.map((p) => p.key)).size).toBe(3);
    for (const p of VISITED_UNRANKED) expect(p.street).not.toBe("");
  });

  it("refuses a visited place that is already ranked", () => {
    expect(rankedAmong(["a", "b", "c"], new Set(["b", "z"]))).toEqual(["b"]);
    expect(rankedAmong(["a"], new Set())).toEqual([]);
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
