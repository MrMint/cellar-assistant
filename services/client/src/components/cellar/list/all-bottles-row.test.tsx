/** Cellars' row to All bottles (All-bottles `door-cellars`, A11). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AllBottlesRow, doorCells, doorLine } from "./AllBottlesRow";
import type { MosaicCell } from "./index-card";

const cell = (key: string, photoUrl: string | null = null): MosaicCell => ({
  key,
  type: "WINE",
  name: key,
  photoUrl,
  photoPlaceholder: null,
  plate: null,
});

test("four pictures: each cellar in turn, photos first, none twice", () => {
  const cards = [
    { mosaic: [cell("a", "/a"), cell("b", "/b")] },
    { mosaic: [cell("c"), cell("a", "/a"), cell("d", "/d")] },
    { mosaic: [cell("e", "/e")] },
  ];
  assert.deepEqual(
    doorCells(cards).map((c) => c.key),
    ["a", "e", "b", "d"],
  );
  assert.deepEqual(doorCells([]), []);
});

test("the counts, and no zero open", () => {
  assert.equal(doorLine(1225, 34), "1,225 bottles · 34 open");
  assert.equal(doorLine(1, 0), "1 bottle");
  assert.equal(doorLine(0, 0), "No bottles yet");
  assert.equal(doorLine(0, 0, true), "No bottles left");
});

test("the whole row is one link, its pictures unread", () => {
  const html = renderToStaticMarkup(
    <AllBottlesRow bottles={225} open={34} cells={[cell("a")]} />,
  );
  assert.equal(html.match(/<a /g)?.length, 1);
  assert.match(html, /href="\/cellars\/all"/);
  assert.match(html, /All bottles<\/span>.*225 bottles · 34 open/);
});
