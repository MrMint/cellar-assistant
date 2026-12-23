import { describe, expect, test } from "bun:test";
import { quickAddWords } from "./quick-add";

describe("quickAddWords (PLC-78)", () => {
  test("in a cellar: the cellar in the title, year · style · maker", () => {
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
    });
  });

  test("no cellar: only the catalog, so it asks which it is", () => {
    const words = quickAddWords({ vintage: "2006" });
    expect(words.title).toBe("Is it this one?");
    expect(words.meta).toBe("2006");
  });

  test("a subtitle that names the maker says it once, last", () => {
    expect(
      quickAddWords({ style: "ÆRØ · India Pale Ale", maker: "ÆRØ" }).meta,
    ).toBe("India Pale Ale · ÆRØ");
  });

  test("empty and repeated parts drop out of the meta line", () => {
    expect(
      quickAddWords({ vintage: " ", style: "Stout", maker: "Stout" }).meta,
    ).toBe("Stout");
  });
});
