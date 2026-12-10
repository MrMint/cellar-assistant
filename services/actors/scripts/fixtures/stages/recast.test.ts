/**
 * Stage `recast` (SD): what it promises the recast boards, checked without a stack. `full` runs it
 * after `scale`; its places are three different ones; its scans are one per state the boards draw,
 * and the failed one's error is in the stored-failure format the API turns into a sentence.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import {
  parseStoredFailure,
  toFinishReasonOf,
} from "@cellar-assistant/contracts";
import { isPlaceCategory } from "@cellar-assistant/contracts/place-categories";
import { describe, expect, it } from "vitest";
import { MENU_SCAN, PLACES } from "../../demo-seed-data.ts";
import { fixtureId } from "../lib/api.ts";
import { fixtureUsers, resolveRuns } from "../registry.ts";
import { DRAFTS, RECAST_DRAFT_KEYS, WHICH_ONE } from "./drafts.ts";
import { blankPng, RECAST, stage } from "./recast.ts";

describe("stage recast", () => {
  it("adds To finish's unknown-kind read to full, beside the Which one? read (H5C-tofinish-3)", () => {
    const reasons = RECAST_DRAFT_KEYS.map((key) => {
      const d = DRAFTS.find((x) => x.key === key);
      return d !== undefined && "read" in d
        ? toFinishReasonOf(
            {
              status: "NEEDS_DETAILS",
              defaults: JSON.stringify(d.read),
              detectedItemType: null,
            },
            false,
          )
        : null;
    });
    expect(reasons).toEqual(["UNKNOWN_KIND"]);
    expect(WHICH_ONE.email).toBe("test@test.com");
  });

  it("runs in full, after scale, and so in empty-cellar too", () => {
    const full = resolveRuns("full").map((r) => r.stage);
    expect(full.indexOf("recast")).toBeGreaterThan(full.indexOf("scale"));
    expect(resolveRuns("empty-cellar").map((r) => r.stage)).toContain("recast");
    expect(resolveRuns("drafts-waiting").map((r) => r.stage)).not.toContain(
      "recast",
    );
    expect(stage.users).toEqual([
      { key: "me", email: "test@test.com" },
      { key: "newcomer", email: "nell.newcomer@demo.test" },
    ]);
  });

  it("makes a closed, a rejected and an addressless place, three different ones", () => {
    const places = RECAST.places;
    expect(places.map((p) => p.verdict).sort()).toEqual(
      ["approved", "closed", "rejected"].sort(),
    );
    expect(new Set(places.map((p) => p.name)).size).toBe(3);
    expect(new Set(places.map((p) => fixtureId(p.key))).size).toBe(3);
    const addressless = places.find((p) => p.verdict === "approved");
    expect(addressless !== undefined && "street" in addressless).toBe(false);
    const rejected = places.find((p) => p.verdict === "rejected");
    expect(rejected !== undefined && "reason" in rejected).toBe(true);
  });

  it("makes a waiting and a failed scan, the failure classed as MenuScanActor writes it", () => {
    expect(RECAST.scans.map((s) => s.status)).toEqual(["pending", "failed"]);
    const failed = RECAST.scans.find((s) => s.status === "failed");
    const error = failed !== undefined && "error" in failed ? failed.error : "";
    expect(parseStoredFailure(error).code).toBe("VALIDATION");
  });

  it("puts the failed and the waiting scan each at its own place, never at the demo scan's (H-46, H5-86)", () => {
    const failed = RECAST.scans.find((s) => s.status === "failed");
    const waiting = RECAST.scans.find((s) => s.status === "pending");
    expect(failed?.place).toBe("Hollow Oak Brewing");
    expect(waiting?.place).toBe("Sakura Izakaya");
    // Lakeside's newest scan stays demo's read one, so the place page's sample reads it.
    expect(PLACES.find((p) => p.key === MENU_SCAN.place)?.name).toBe(
      "Lakeside Tap House",
    );
    for (const s of RECAST.scans) {
      expect(s.place).not.toBe("Lakeside Tap House");
      expect(PLACES.some((p) => p.name === s.place)).toBe(true);
    }
  });

  it("suggests categories on me's pending place and the rejected one: listed, new to each (H5-86)", () => {
    const onPlace = (name: string): readonly string[] | undefined =>
      PLACES.find((p) => p.name === name)?.categories ??
      RECAST.places.find((p) => p.name === name)?.categories;
    expect(RECAST.suggestions.map((g) => g.place)).toEqual([
      "Night Heron Mezcaleria",
      "Quarry Lane Bottle Shop",
    ]);
    expect(
      PLACES.find((p) => p.name === "Night Heron Mezcaleria")?.underReview,
    ).toBe(true);
    expect(
      RECAST.places.find((p) => p.name === "Quarry Lane Bottle Shop")?.verdict,
    ).toBe("rejected");
    for (const g of RECAST.suggestions) {
      const current = onPlace(g.place);
      expect(current, g.place).toBeDefined();
      for (const c of g.categories) {
        expect(isPlaceCategory(c), c).toBe(true);
        expect(current?.includes(c), `${g.place} already ${c}`).toBe(false);
      }
    }
  });

  it("makes no one on an --only run, so friends-quiet has no newcomer to sign in as (FI1-28)", async () => {
    expect(stage.usersFor([])).toEqual(stage.users);
    for (const only of ["befriend", "unfriend", "ridge-open"])
      expect(stage.usersFor(["--only", only])).toEqual([
        { key: "me", email: "test@test.com" },
      ]);
    const quiet = await fixtureUsers("friends-quiet");
    expect(quiet.map((u) => u.email)).not.toContain("nell.newcomer@demo.test");
    const full = await fixtureUsers("full");
    expect(full.map((u) => u.email)).toContain("nell.newcomer@demo.test");
    // full's users carry through to a fixture on top of it.
    expect((await fixtureUsers("ridge-open")).map((u) => u.email)).toContain(
      "nell.newcomer@demo.test",
    );
  });

  it("adds WHICH_ONE's catalogue tequilas to full (H5-87 HF-2)", () => {
    const src = readFileSync(
      fileURLToPath(new URL("./recast.ts", import.meta.url)),
      "utf8",
    );
    const main = src.slice(src.indexOf("async function main()"));
    expect(main).toMatch(/seedWhichOneCatalog\(\)/);
    expect(WHICH_ONE.candidates).toHaveLength(2);
  });

  it("gives Ridge's onboarding a front label in full, so its edit page offers Re-read label (FD-D6)", () => {
    expect(RECAST.ridgeLabel.wine).toBe("Ridge Lytton Springs");
    const keys = [
      RECAST.ridgeLabel.key,
      ...RECAST.scans.map((s) => `file:${s.key}`),
    ];
    expect(new Set(keys.map(fixtureId)).size).toBe(keys.length);
    // `main`'s full run, not an `--only` mode, sets it: read the source the stage runs.
    const src = readFileSync(
      fileURLToPath(new URL("./recast.ts", import.meta.url)),
      "utf8",
    );
    const full = src.slice(src.indexOf("async function main"));
    const afterOnly = full.slice(full.indexOf('if (mode !== "all")'));
    expect(afterOnly).toMatch(/await stepRidgeLabel\(me\);/);
    const step = src.slice(src.indexOf("async function stepRidgeLabel"));
    expect(step).toMatch(/uploadBlank\(key, "label-front"\)/);
    expect(step).toMatch(/set front_label_image_id/);
  });

  it("names the empty list the manifest expects", () => {
    expect(RECAST.tierList.name).toBe("Empty list");
  });

  it("uploads a well-formed PNG for each scan", () => {
    const png = blankPng();
    expect([...png.subarray(0, 8)]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(png.readUInt32BE(16)).toBe(120);
    expect(png.readUInt32BE(20)).toBe(160);
    const idatAt = png.indexOf("IDAT");
    const len = png.readUInt32BE(idatAt - 4);
    const raw = inflateSync(png.subarray(idatAt + 4, idatAt + 4 + len));
    expect(raw.length).toBe((120 + 1) * 160);
  });
});
