/**
 * seed-5b.ts without a stack: which review bodies are rewritten (ITM-52), the stand-in place
 * photo is a well-formed RGB PNG and the top four are the list's own order (LST-49), and the two
 * Ridge modes write what open-bottle and finish-ask need (H5-45).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  FAVORITES,
  FRIENDSHIPS,
  RECIPES,
  USERS,
} from "../../demo-seed-data.ts";
import { LABELLED } from "../corpus/labelled.ts";
import { EXTRA_USERS } from "../corpus/words.ts";
import { resolveRuns } from "../registry.ts";
import { recastMode, stage as recastStage } from "../stages/recast.ts";
import {
  CHECK_DETAILS_GUESS,
  DISCOVER_LISTS,
  DISCOVER_PAGE,
  FRIEND_PICKS,
  legacyNote,
  NO_CELLAR_VIEWER,
  PHOTO_COUNT,
  PHOTO_TINTS,
  photoTargets,
  READY_INSIGHTS,
  READY_INSIGHTS_AT,
  RECIPE_FIXTURES,
  RECIPE_MODES,
  RECIPE_STATE_RECIPE,
  RIDGE_FIXTURES,
  RIDGE_MODES,
  tintedPng,
  topOf,
} from "./seed-5b.ts";

describe("legacyNote", () => {
  it("unwraps the demo seed's { text } body, the shape the client reads as no note", () => {
    expect(legacyNote({ text: "Brambly and fresh." })).toBe(
      "Brambly and fresh.",
    );
  });

  it("leaves every shape the client already reads, and empty bodies, alone", () => {
    expect(legacyNote("plain words")).toBeNull();
    expect(legacyNote({ root: { children: [] } })).toBeNull();
    expect(legacyNote({ body: "a body" })).toBeNull();
    expect(legacyNote({ text: "   " })).toBeNull();
    expect(legacyNote({ text: 3 })).toBeNull();
    expect(legacyNote(null)).toBeNull();
    expect(legacyNote(["x"])).toBeNull();
  });
});

describe("place photos", () => {
  it("draws a well-formed RGB PNG of the asked size", () => {
    const png = tintedPng([10, 20, 30], 8, 4);
    expect([...png.subarray(0, 8)]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(png.readUInt32BE(16)).toBe(8);
    expect(png.readUInt32BE(20)).toBe(4);
    expect(png[25]).toBe(2); // colour type RGB
    const at = png.indexOf("IDAT");
    const raw = inflateSync(
      png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4)),
    );
    expect(raw.length).toBe((8 * 3 + 1) * 4);
    expect([...raw.subarray(1, 4)]).toEqual([10, 20, 30]);
  });

  it("takes the top four as the list draws them: band high to low, then position", () => {
    const rows = [
      { name: "c", band: 4, position: 0 },
      { name: "b", band: 5, position: 1 },
      { name: "a", band: 5, position: 0 },
      { name: "d", band: 4, position: 1 },
      { name: "e", band: 3, position: 0 },
    ];
    expect(topOf(rows, PHOTO_COUNT).map((r) => r.name)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
    expect(PHOTO_TINTS).toHaveLength(PHOTO_COUNT);
  });

  it("photographs #2 to #5, never the list's #1 (F-190: ranked-top draws #1 on its map, no strip)", () => {
    const rows = [
      { name: "c", band: 4, position: 0 },
      { name: "b", band: 5, position: 1 },
      { name: "a", band: 5, position: 0 },
      { name: "d", band: 4, position: 1 },
      { name: "e", band: 3, position: 0 },
      { name: "f", band: 3, position: 1 },
    ];
    expect(photoTargets(rows, PHOTO_COUNT).map((r) => r.name)).toEqual([
      "b",
      "c",
      "d",
      "e",
    ]);
  });
});

describe("Ridge's bottle", () => {
  it("seals it (no open date, full) or leaves it open at 0%", () => {
    expect(RIDGE_MODES["ridge-sealed"]).toEqual({
      openAt: null,
      percentageRemaining: 100,
    });
    expect(RIDGE_MODES["ridge-empty"]).toEqual({ percentageRemaining: 0 });
  });

  it("is a fixture on top of full, each a recast --only mode", () => {
    for (const mode of RIDGE_FIXTURES) {
      const runs = resolveRuns(mode);
      expect(runs.map((r) => r.stage)).toEqual([
        "demo",
        "scale",
        "recast",
        "flavour",
        "recast",
      ]);
      expect(recastMode(runs.at(-1)?.args ?? [])).toBe(mode);
    }
    expect(() => recastMode(["--only", "ridge-full"])).toThrow(
      /takes unfriend, befriend, ridge-open, ridge-empty, ridge-sealed, ridge-guess, recipe-draft, recipe-private/,
    );
  });

  it("is left as the boards draw it by full: recast opens no bottle and seeds no guess (FR-2)", () => {
    const src = readFileSync(
      fileURLToPath(new URL("../stages/recast.ts", import.meta.url)),
      "utf8",
    );
    const main = src.slice(src.indexOf("async function main()"));
    const all = main.slice(main.indexOf('if (mode !== "all")'));
    const fullRun = all.slice(all.indexOf("return;\n  }") + 1);
    expect(fullRun).not.toMatch(/seedOpenedBottle|seedAiGuess|setRidgeBottle/);
  });
});

describe("favourites (H5-99)", () => {
  it("gives test@test.com the four pin-favorites draws, written oldest first", () => {
    expect(FAVORITES.me).toEqual([
      "w_ridge",
      "b_dupont",
      "s_lagavulin",
      "c_kochere",
    ]);
  });

  it("loves no recipe: /favorites lists loved recipes too, and the board draws none", () => {
    expect(RECIPES.filter((r) => r.loved).map((r) => r.name)).toEqual([]);
  });
});

describe("a recipe's share states (F-168)", () => {
  it("turns test@test.com's own published Espresso Martini, which full leaves public", () => {
    const r = RECIPES.find((x) => x.name === RECIPE_STATE_RECIPE);
    expect(r?.owner).toBe("me");
    expect(r?.privacy).toBe("PUBLIC");
  });

  it("makes a private draft, or a private published recipe", () => {
    expect(RECIPE_MODES["recipe-draft"]).toEqual({
      privacy: "PRIVATE",
      isDraft: true,
    });
    expect(RECIPE_MODES["recipe-private"]).toEqual({
      privacy: "PRIVATE",
      isDraft: false,
    });
  });

  it("is a fixture on top of full, each a recast --only mode that full never runs", () => {
    for (const mode of RECIPE_FIXTURES) {
      const runs = resolveRuns(mode);
      expect(runs.map((r) => r.stage)).toEqual([
        "demo",
        "scale",
        "recast",
        "flavour",
        "recast",
      ]);
      expect(recastMode(runs.at(-1)?.args ?? [])).toBe(mode);
    }
    const src = readFileSync(
      fileURLToPath(new URL("../stages/recast.ts", import.meta.url)),
      "utf8",
    );
    const main = src.slice(src.indexOf("async function main()"));
    const fullRun = main.slice(main.indexOf("const me = await userIdFor"));
    expect(fullRun).not.toMatch(/setRecipeState/);
  });

  it("writes only the named recipe of the signed-in author", () => {
    const src = readFileSync(
      fileURLToPath(new URL("./seed-5b.ts", import.meta.url)),
      "utf8",
    );
    const fn = src.slice(src.indexOf("async function setRecipeState"));
    const update = fn.slice(0, fn.indexOf("returning id"));
    expect(update).toMatch(
      /where created_by_id = \$\{me\}::uuid and name = \$\{RECIPE_STATE_RECIPE\}/,
    );
  });
});

describe("Discover lists (H5-70)", () => {
  const key = (email: string) =>
    [...USERS, ...EXTRA_USERS].find((u) => u.email === email)?.key;
  it("are one more than Discover's page, so Show more appears", () => {
    expect(DISCOVER_LISTS.length).toBe(DISCOVER_PAGE + 1);
  });
  it("belong to seeded users who are not me and not my friends", () => {
    const mine = new Set<string>(
      FRIENDSHIPS.filter((f) => f.includes("me")).flatMap((f) => [...f]),
    );
    for (const list of DISCOVER_LISTS) {
      const owner = key(list.owner);
      expect(owner, list.owner).toBeDefined();
      expect(mine.has(owner ?? "me"), list.owner).toBe(false);
    }
  });
  it("have distinct names, so their fixture ids don't collide", () => {
    expect(new Set(DISCOVER_LISTS.map((l) => l.name)).size).toBe(
      DISCOVER_LISTS.length,
    );
  });
});

describe("READY_INSIGHTS (H5-74)", () => {
  it("fills every heading the panel draws, palateProfile first since the panel needs it", () => {
    for (const v of Object.values(READY_INSIGHTS))
      expect(v.length).toBeGreaterThan(0);
    expect(Object.keys(READY_INSIGHTS)).toEqual([
      "palateProfile",
      "archetype",
      "archetypeDescription",
      "hotTake",
      "blindSpots",
      "recommendation",
    ]);
  });

  it("were written at a fixed moment before the fixture clock (H5-194 / F-192)", () => {
    expect(READY_INSIGHTS_AT).toBe("2026-11-30T18:00:00.000Z");
    expect(Date.parse(READY_INSIGHTS_AT)).toBeLessThan(
      Date.parse("2026-12-02T18:00:00-06:00"),
    );
  });
});

describe("a friend's picks for Try this next (H5-195 / F-193)", () => {
  const boards = fileURLToPath(
    new URL("../../../../../docs/design/boards/", import.meta.url),
  );
  it("are ranked by a friend of me, in the top two bands", () => {
    const owner = USERS.find((u) => u.email === FRIEND_PICKS.by)?.key;
    expect(owner).toBeDefined();
    expect(
      FRIENDSHIPS.some((f) => f.includes("me") && f.includes(owner ?? "me")),
    ).toBe(true);
    for (const p of FRIEND_PICKS.places)
      expect(p.band).toBeGreaterThanOrEqual(4);
  });
  it("are invented: no board names them", () => {
    const listed = readFileSync(`${boards}manifest.json`, "utf8");
    const tier = readFileSync(`${boards}screens/Tier-list.dc.html`, "utf8");
    for (const p of FRIEND_PICKS.places) {
      expect(listed.includes(p.name), p.name).toBe(false);
      expect(tier.includes(p.name), p.name).toBe(false);
    }
  });
});

describe("recipes named for whiskey (H5-54)", () => {
  it("give a name match, since recipe search reads names only without embeddings", () => {
    const named = RECIPES.filter(
      (r) => r.privacy === "PUBLIC" && /whiskey/i.test(r.name),
    );
    expect(named.length).toBeGreaterThanOrEqual(2);
  });
});

describe("the no-cellar viewer (H5-77)", () => {
  it("is a new account, never one the boards' cast keeps cellars for", () => {
    const taken = [
      ...USERS.map((u) => u.email),
      ...EXTRA_USERS.map((u) => u.email),
      "test@test.com",
      "test2@test.com",
    ];
    expect(taken).not.toContain(NO_CELLAR_VIEWER.email);
  });

  it("is a user key of full, so a manifest step can sign in as it", () => {
    expect(recastStage.users).toContainEqual({
      key: NO_CELLAR_VIEWER.key,
      email: NO_CELLAR_VIEWER.email,
    });
    expect(resolveRuns("full").map((r) => r.stage)).toContain("recast");
  });
});

describe("check-details guess (H5-75)", () => {
  it("is Boon's style, a geuze in full's corpus, as the board's card asks", () => {
    const boon = Object.values(LABELLED).find(
      (l) => l.name === CHECK_DETAILS_GUESS.beer,
    );
    expect(boon).toBeDefined();
    expect(JSON.stringify(boon)).toContain("GEUZE");
    expect(CHECK_DETAILS_GUESS.field).toBe("style");
  });
});
