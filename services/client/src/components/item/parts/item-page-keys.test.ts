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
      <section id="your-review"><button data-name="stars">Rate it</button></section>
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

  test("the keys dialog lists them", () => {
    assert.deepEqual(
      ITEM_PAGE_KEYS.rows.slice(0, 5).map((row) => row.keys),
      ["C", "P", "B", "H", "R"],
    );
  });
});
