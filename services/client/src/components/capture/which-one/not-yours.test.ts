import { describe, expect, test } from "bun:test";
import { notYours } from "./not-yours";

describe("notYours (ADD-30)", () => {
  test("names the owner and offers the viewer's own cellar", () => {
    const sheet = notYours({
      cellarName: "Wine Rack",
      ownerName: "Sam",
      own: { id: "c-mine", name: "Home Cellar" },
    });
    expect(sheet.title).toBe("Wine Rack is Sam’s");
    expect(sheet.body).toBe("Only Sam adds bottles here.");
    expect(sheet.addText).toBe("Add to Home Cellar");
    expect(sheet.addHref).toBe("/add?cellar=c-mine");
  });

  test("the door goes to the viewer's cellar, never the one shown", () => {
    const sheet = notYours({
      cellarName: "Wine Rack",
      ownerName: "Sam",
      own: { id: "c-mine", name: "Home Cellar" },
      type: "BEER",
    });
    expect(sheet.addHref).toBe("/add?cellar=c-mine&type=BEER");
  });

  test("with no cellar of your own there is no add", () => {
    const sheet = notYours({ cellarName: "Wine Rack", ownerName: "Sam" });
    expect(sheet.addText).toBeUndefined();
    expect(sheet.addHref).toBeUndefined();
  });

  test("an unknown owner still reads as a sentence", () => {
    const sheet = notYours({ cellarName: "Wine Rack", ownerName: " " });
    expect(sheet.title).toBe("Wine Rack isn't yours");
    expect(sheet.body).toBe("Only its owners add bottles here.");
  });

  test("F-28: the owner goes by first name, as the board draws it", () => {
    const sheet = notYours({ cellarName: "Wine Rack", ownerName: "Sam Lee" });
    expect(sheet.title).toBe("Wine Rack is Sam’s");
    expect(sheet.body).toBe("Only Sam adds bottles here.");
  });
});
