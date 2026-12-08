/**
 * Stage `recast` (SD): what it promises the recast boards, checked without a stack. `full` runs it
 * after `scale`; its places are three different ones; its scans are one per state the boards draw,
 * and the failed one's error is in the stored-failure format the API turns into a sentence.
 */
import { inflateSync } from "node:zlib";
import { parseStoredFailure } from "@cellar-assistant/contracts";
import { describe, expect, it } from "vitest";
import { fixtureId } from "../lib/api.ts";
import { resolveRuns } from "../registry.ts";
import { blankPng, RECAST, stage } from "./recast.ts";

describe("stage recast", () => {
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

  it("puts the failed scan at its own place, so scan-failed and scan-slow draw two pages (H-46)", () => {
    const failed = RECAST.scans.find((s) => s.status === "failed");
    const waiting = RECAST.scans.find((s) => s.status === "pending");
    expect(failed !== undefined && "place" in failed && failed.place).toBe(
      "Hollow Oak Brewing",
    );
    // The waiting scan stays at the demo scan's place (Lakeside Tap House).
    expect(waiting !== undefined && "place" in waiting).toBe(false);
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
