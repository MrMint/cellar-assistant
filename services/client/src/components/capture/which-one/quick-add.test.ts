import { describe, expect, test } from "bun:test";
import { quickAddWords } from "./quick-add";

describe("quickAddWords (PLC-78)", () => {
  test("in a cellar: the cellar in the title, Add one more, year · style · maker", () => {
    expect(
      quickAddWords({
        cellarName: "Home Cellar",
        vintage: "2006",
        style: "Red wine",
        maker: "Bodega Norton",
      }),
    ).toEqual({
      title: "In Home Cellar already?",
      meta: "2006 · Red wine · Bodega Norton",
      confirmText: "Add one more",
    });
  });

  test("never +1", () => {
    const words = quickAddWords({ cellarName: "Home Cellar" });
    expect(words.confirmText).not.toContain("+1");
  });

  test("no cellar: only the catalog, so Use this", () => {
    const words = quickAddWords({ vintage: "2006" });
    expect(words.title).toBe("Is it this one?");
    expect(words.confirmText).toBe("Use this");
    expect(words.meta).toBe("2006");
  });

  test("empty and repeated parts drop out of the meta line", () => {
    expect(
      quickAddWords({ vintage: " ", style: "Stout", maker: "Stout" }).meta,
    ).toBe("Stout");
  });
});
