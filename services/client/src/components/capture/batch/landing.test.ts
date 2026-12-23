import { describe, expect, test } from "bun:test";
import type { CaptureRow } from "./captures";
import { landedHref, landing, MAX_LANDED, parseLanded } from "./landing";

const row = (
  id: string,
  status: CaptureRow["status"],
  extra: Partial<CaptureRow> = {},
): CaptureRow => ({ id, status, fileName: `${id}.jpg`, ...extra });

describe("MC-landed", () => {
  test("the shelf URL names this run's bottles, at most fifty", () => {
    expect(landedHref("c1", [])).toBe("/cellars/c1/items");
    expect(landedHref("c1", ["a", "b"])).toBe("/cellars/c1/items?landed=a,b");
    const many = Array.from({ length: 60 }, (_, i) => `ci-${i}`);
    expect(
      new URL(landedHref("c1", many), "http://x").searchParams
        .get("landed")
        ?.split(","),
    ).toHaveLength(MAX_LANDED);
  });

  test("parseLanded reads the param back, without blanks or repeats", () => {
    expect(parseLanded("a, b,,a")).toEqual(["a", "b"]);
    expect(parseLanded(undefined)).toEqual([]);
    expect(parseLanded(["a", "b"])).toEqual(["a", "b"]);
  });
});

describe("landing", () => {
  test("landed: everything settled, one bottle, Undo by name", () => {
    const result = landing("c1", [
      row("r1", "added", { name: "Boon Geuze", cellarItemId: "ci-1" }),
      row("r2", "undone", { name: "Other", cellarItemId: "ci-2" }),
    ]);
    expect(result.href).toBe("/cellars/c1/items?landed=ci-1");
    expect(result.toast).toEqual({
      kind: "added",
      message: "Added Boon Geuze",
      undoLabel: "Undo adding Boon Geuze",
      rowIds: ["r1"],
    });
  });

  test("kept: rows still waiting go to To finish, View", () => {
    const result = landing("c1", [
      row("r1", "added", { name: "A", cellarItemId: "ci-1" }),
      row("r2", "which"),
      row("r3", "reading"),
    ]);
    expect(result.toast).toEqual({
      kind: "kept",
      message: "2 kept in To finish",
      href: "/to-finish",
    });
    expect(result.href).toBe("/cellars/c1/items?landed=ci-1");
  });

  test("R-600: one undone back into To finish is kept there", () => {
    const { toast } = landing("c1", [
      row("r1", "undone", { cellarItemId: "ci-1", draftDone: true }),
      row("r2", "which"),
      row("r3", "undone", { cellarItemId: "ci-3" }),
    ]);
    expect(toast).toMatchObject({ message: "2 kept in To finish" });
  });

  test("an undone bottle never lands as new", () => {
    const result = landing("c1", [
      row("r1", "undone", { cellarItemId: "ci-1" }),
    ]);
    expect(result).toEqual({ href: "/cellars/c1/items", toast: null });
  });
});

describe("landing after a stop (F-17)", () => {
  test("photos never sent are not counted as kept; the toast says so", () => {
    const rows = [
      row("r1", "which"),
      row("r2", "waiting"),
      row("r3", "waiting"),
    ];
    expect(landing("c1", rows, { stopped: true }).toast).toEqual({
      kind: "kept",
      message: "1 kept in To finish · 2 photos not sent",
      href: "/to-finish",
    });
  });

  test("CAPTURE-11: a waiting photo the server kept is kept; a failed one with no session isn't", () => {
    const rows = [
      row("r1", "waiting", { kept: true, replaces: "ob-1" }),
      row("r2", "failed", { onboardingId: "ob-2" }),
      row("r3", "failed"),
    ];
    expect(landing("c1", rows, { stopped: true }).toast).toMatchObject({
      message: "2 kept in To finish · 1 photo not sent",
    });
  });

  test("nothing kept, only unsent photos: no View, just what was left", () => {
    expect(
      landing("c1", [row("r1", "waiting")], { stopped: true }).toast,
    ).toEqual({ kind: "unsent", message: "1 photo not sent" });
  });

  test("a run still going sends its waiting photos: they are kept", () => {
    expect(landing("c1", [row("r1", "waiting")]).toast).toMatchObject({
      kind: "kept",
      message: "1 kept in To finish",
    });
  });
});
