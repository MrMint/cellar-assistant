import { describe, expect, test } from "bun:test";
import { barcodeCard } from "./barcode-card";

const item = (
  name: string,
  extra: { vintage?: string; subtitle?: string },
) => ({
  type: "SPIRIT" as const,
  item: { id: name, itemId: name, name, ...extra },
});

describe("barcodeCard (ADD-45, ADD-47)", () => {
  test("names the item the code found, with one Add", () => {
    const words = barcodeCard(item("Blanco", { subtitle: "Tequila" }));
    expect(words.title).toBe("Blanco");
    expect(words.sub).toBe("Tequila");
    expect(words.was).toBeUndefined();
    expect(words.addText).toBe("Add");
    expect(words.addLabel).toBe("Add: Blanco");
  });

  test("a second code says what it replaced", () => {
    const words = barcodeCard(
      item("Blanco", { vintage: "2019", subtitle: "Tequila" }),
      "Centenario XO",
    );
    expect(words.sub).toBe("2019 · Tequila");
    expect(words.was).toBe("Replaced Centenario XO");
  });

  test("the same item again replaces nothing", () => {
    expect(barcodeCard(item("Blanco", {}), "Blanco").was).toBeUndefined();
  });
});
