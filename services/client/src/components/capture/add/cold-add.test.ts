/**
 * F-10 / F-12 (C-add-2, W-a-2): a cold `/add` from `md` up. URLs that carry
 * a draft, a replaced draft, a retry or a photo are the capture surface at
 * every width; the rest open the Add dialog over the page behind, keeping
 * `?cellar=`; `?mode=type|import` is imports' screen.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { addCarriesWork, coldAdd, importHref } from "./cold-add";

const reader = (query: string) => {
  const params = new URLSearchParams(query);
  return (name: string) => params.get(name);
};

describe("coldAdd", () => {
  test("To finish's More fields, Back label, Replace photo pass through", () => {
    for (const query of [
      "draft=d1&type=WINE",
      "draft=d1&type=WINE&back=1",
      "cellar=c1&replaces=d1",
      "retry=f1",
      "mode=bottle&photo=p1",
    ]) {
      assert.equal(addCarriesWork(reader(query)), true, query);
      assert.deepEqual(coldAdd(reader(query)), { kind: "route" }, query);
    }
  });

  test("search's Add it and a bare /add open the dialog", () => {
    assert.deepEqual(coldAdd(reader("name=sotol")), {
      kind: "dialog",
      cellar: undefined,
    });
    assert.deepEqual(coldAdd(reader("")), {
      kind: "dialog",
      cellar: undefined,
    });
    assert.deepEqual(coldAdd(reader("mode=bottle")), {
      kind: "dialog",
      cellar: undefined,
    });
  });

  test("To finish's Add an item keeps its cellar", () => {
    assert.deepEqual(coldAdd(reader("cellar=c1")), {
      kind: "dialog",
      cellar: "c1",
    });
  });

  test("an empty param is no param", () => {
    assert.equal(addCarriesWork(reader("draft=&photo=%20")), false);
  });

  test("?mode=type|import is imports' screen, with the cellar", () => {
    assert.deepEqual(coldAdd(reader("mode=type&cellar=c1")), {
      kind: "import",
      href: "/add/import?mode=type&cellar=c1",
    });
    assert.deepEqual(coldAdd(reader("mode=import")), {
      kind: "import",
      href: importHref("import", null),
    });
  });
});
