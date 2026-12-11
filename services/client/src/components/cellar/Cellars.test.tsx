/**
 * Cellars-desktop § Keys, the index: J / K walk the cards in reading order,
 * the arrows only once a card has focus (else they are the page's to
 * scroll), and the walk stops at either end.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars" });

const { CELLARS_INDEX_KEYS, deskOnly, stepCard } = await import("./Cellars");

const links = () =>
  ["a", "b", "c"].map((id) => {
    const a = document.createElement("a");
    a.id = id;
    return a;
  });

describe("index keys: J / K and the arrows (Cellars-desktop)", () => {
  test("with no card focused, J takes the first and K the last", () => {
    const all = links();
    assert.equal(stepCard(all, document.body, 1, false)?.id, "a");
    assert.equal(stepCard(all, document.body, -1, false)?.id, "c");
  });

  test("an arrow with no card focused is left to the page", () => {
    assert.equal(stepCard(links(), document.body, 1, true), null);
  });

  test("from a card, the next or previous one, stopping at the ends", () => {
    const all = links();
    assert.equal(stepCard(all, all[0] ?? null, 1, true)?.id, "b");
    assert.equal(stepCard(all, all[1] ?? null, -1, false)?.id, "a");
    assert.equal(stepCard(all, all[2] ?? null, 1, false)?.id, "c");
    assert.equal(stepCard(all, all[0] ?? null, -1, true)?.id, "a");
  });

  test("no cards, no step", () => {
    assert.equal(stepCard([], document.body, 1, false), null);
  });

  test("the keys dialog lists the board's index keys", () => {
    assert.deepEqual(
      CELLARS_INDEX_KEYS.rows.map((row) => row.keys),
      ["J K", "Enter", "Shift N", "R", "D"],
    );
  });

  test("F-77 (C-core-8): below md the index keys decline, so R never jumps to Recipes on a narrow iPad", () => {
    let ran = 0;
    const handler = () => {
      ran += 1;
      return true;
    };
    assert.equal(deskOnly(false, handler)({ key: "r" } as never), false);
    assert.equal(ran, 0, "a phone or narrow tablet never runs the key");
    assert.equal(deskOnly(true, handler)({ key: "r" } as never), true);
    assert.equal(ran, 1);
  });
});
