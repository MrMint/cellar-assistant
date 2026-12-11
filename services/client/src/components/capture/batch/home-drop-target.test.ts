/**
 * Home's drop (F-20, F-21): a photo dropped on Home goes into the cellar
 * the where-block shows, not the last cellar visited, and the drop mounts
 * at the breakpoint Home's two columns and its drop copy start at.
 */
import { describe, expect, mock, test } from "bun:test";

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const { HOME_DROP_FROM, dropCellar, shownDropCellar } = await import(
  "@/app/(authenticated)/(home)/HomeDrop"
);

const cellar = (id: string, home = false) => ({
  id,
  name: `Cellar ${id}`,
  itemCount: 3,
  noun: "items" as const,
  with: [],
  home,
});
const cellars = [cellar("c-home", true), cellar("c-bar"), cellar("c-attic")];
const NOW = Date.now();

describe("shownDropCellar (F-20)", () => {
  test("the sheet's pick, not the last cellar visited", () => {
    const where = { cellarId: "c-attic" };
    const pick = { kind: "cellar", id: "c-bar", at: NOW } as const;
    expect(shownDropCellar({ where, pick, cellars })?.id).toBe("c-bar");
    // What the drop used before: the last cellar visited.
    expect(dropCellar(cellars, where.cellarId)?.id).toBe("c-attic");
  });

  test("at a place the block shows the place: your home cellar", () => {
    const pick = { kind: "place", id: "p1", name: "Bar", at: NOW } as const;
    expect(
      shownDropCellar({ where: { cellarId: "c-bar" }, pick, cellars })?.id,
    ).toBe("c-home");
  });

  test("no pick: the cellar the block shows from MC-where", () => {
    expect(
      shownDropCellar({
        where: { cellarId: "c-bar" },
        pick: undefined,
        cellars,
      })?.id,
    ).toBe("c-bar");
  });

  test("no cellar you may add to: no drop", () => {
    expect(
      shownDropCellar({ where: {}, pick: undefined, cellars: [] }),
    ).toBeNull();
  });
});

describe("HOME_DROP_FROM (F-21)", () => {
  test("one breakpoint with Home's columns and its drop copy: lg", () => {
    expect(HOME_DROP_FROM).toBe("lg");
  });
});
