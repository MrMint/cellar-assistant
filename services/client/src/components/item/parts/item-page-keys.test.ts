/**
 * The item page's C, P, B, H, R (Cellars-desktop `item`): each presses the
 * page's first control for it, and a key with no control (or a disabled
 * one) is declined so it goes on to the shell.
 */
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/wines/w1" });

const { pressItemKey, ITEM_PAGE_KEYS } = await import("./ItemPageKeys");

const page = (html: string) => {
  document.body.innerHTML = html;
  const clicked: string[] = [];
  for (const el of document.querySelectorAll<HTMLElement>("[data-name]")) {
    el.addEventListener("click", () => clicked.push(el.dataset.name ?? ""));
  }
  return clicked;
};

afterEach(() => {
  document.body.innerHTML = "";
});

describe("item page keys", () => {
  test("each key presses the lead control for it", () => {
    const clicked = page(`
      <button data-item-key="c" data-name="check-in">Check in</button>
      <ul>
        <li data-slot="your-bottle"><button data-name="row-1">Open</button>
          <button data-item-key="p" data-name="pour-1">Pour…</button></li>
        <li data-slot="your-bottle"><button data-name="row-2">2 bottles</button>
          <button data-item-key="p" data-name="open-2">Open one</button></li>
      </ul>
      <div data-slot="item-heart"><button data-name="heart">♥</button></div>
      <section id="your-review"><button data-item-key="r" data-name="stars">Rate it</button>
        <button data-name="note">Add a note</button></section>
    `);
    for (const key of ["c", "p", "b", "h", "r"]) {
      assert.equal(pressItemKey(document, key), true, key);
    }
    assert.deepEqual(clicked, [
      "check-in",
      "pour-1",
      "row-1",
      "heart",
      "stars",
    ]);
  });

  test("no control, a disabled one, or another key: declined, nothing pressed", () => {
    const clicked = page(
      `<button data-item-key="p" data-name="open" disabled>Opening</button>`,
    );
    assert.equal(pressItemKey(document, "p"), false);
    assert.equal(pressItemKey(document, "c"), false);
    assert.equal(pressItemKey(document, "x"), false);
    assert.deepEqual(clicked, []);
  });

  test("F-80: R with the rating editor open focuses the stars, never Save", () => {
    const clicked = page(`
      <section id="your-review">
        <div data-item-key="r" data-item-key-action="focus" role="radiogroup">
          <input type="radio" name="s" value="1" data-name="star-1" />
          <input type="radio" name="s" value="2" data-name="star-2" checked />
        </div>
        <textarea></textarea>
        <button data-name="save">Save</button>
        <button data-name="cancel">Cancel</button>
      </section>
    `);
    assert.equal(pressItemKey(document, "r"), true);
    assert.deepEqual(clicked, []);
    assert.equal(
      (document.activeElement as HTMLElement | null)?.dataset.name,
      "star-2",
    );
  });

  test("the keys dialog lists them", () => {
    assert.deepEqual(
      ITEM_PAGE_KEYS.rows.slice(0, 5).map((row) => row.keys),
      ["C", "P", "B", "H", "R"],
    );
  });
});
