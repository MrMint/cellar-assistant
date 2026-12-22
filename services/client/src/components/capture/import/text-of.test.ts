/** VI-4: the file's text, whatever a spreadsheet saved it as. */
import { expect, test } from "bun:test";
import { textOf } from "./parse";

const SAID = "Name\nChâteau Côte-Rôtie\n";
const utf16 = (text: string, little: boolean) => {
  const bytes = new Uint8Array((text.length + 1) * 2);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0xfeff, little);
  for (let at = 0; at < text.length; at += 1)
    view.setUint16((at + 1) * 2, text.charCodeAt(at), little);
  return bytes;
};

test("UTF-8, with and without a byte-order mark", () => {
  expect(textOf(new TextEncoder().encode(SAID))).toBe(SAID);
  expect(textOf(new TextEncoder().encode(`\ufeff${SAID}`))).toBe(SAID);
});
test("UTF-16 by its byte-order mark", () => {
  expect(textOf(utf16(SAID, true))).toBe(SAID);
  expect(textOf(utf16(SAID, false))).toBe(SAID);
});
test("anything else is Windows-1252, its curly quotes and euro sign too", () => {
  expect(
    textOf(Uint8Array.from([0x93, 0x43, 0x68, 0xe2, 0x74, 0x94, 0x80])),
  ).toBe("“Chât”€");
});
