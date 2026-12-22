import { describe, expect, test } from "bun:test";
import { printedBarcode } from "./printed-barcode";

describe("printedBarcode (VF-15)", () => {
  test("each kind has the digits its label has", () => {
    expect(printedBarcode({ text: "73513537" })).toBe("73513537");
    expect(printedBarcode({ text: "0036000291452" })).toBe("036000291452");
    expect(printedBarcode({ text: "036000291452" })).toBe("036000291452");
    expect(printedBarcode({ text: "5000267014203" })).toBe("5000267014203");
  });

  test("a code that isn't a number is shown as it is", () => {
    expect(printedBarcode({ text: "ABC-123" })).toBe("ABC-123");
  });
});
