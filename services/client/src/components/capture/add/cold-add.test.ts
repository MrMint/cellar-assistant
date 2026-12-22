/**
 * F-10 / F-12 (C-add-2, W-a-2): a cold `/add` from `md` up. URLs that carry
 * a draft, a replaced draft, a retry or a photo are the capture surface at
 * every width; the rest open the Add dialog over the page behind, keeping
 * `?cellar=`; `?mode=type|import` is imports' screen.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  addCarriesWork,
  barcodeInHand,
  coldAdd,
  coldAddLeave,
  importHref,
  importStartOf,
  reopenAddOnReturn,
  takeAddReturn,
  wantsToTry,
} from "./cold-add";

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

  test("HOME-10: search's Add it opens Type it with the words", () => {
    assert.equal(importStartOf(reader("mode=type&name=sotol")).name, "sotol");
  });

  test("a name with no mode and a bare /add open the dialog", () => {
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

  test("H-47: exactly cellar=none&want=1 adds to Want to try", () => {
    assert.equal(wantsToTry(reader("cellar=none&want=1")), true);
    assert.deepEqual(coldAdd(reader("cellar=none&want=1")), { kind: "route" });
    for (const [query, cellar] of [
      ["cellar=none", "none"],
      ["want=1", undefined],
      ["cellar=none&want=true", "none"],
      ["cellar=c1&want=1", "c1"],
      ["cellar=None&want=1", "None"],
    ] as const) {
      assert.equal(wantsToTry(reader(query)), false, query);
      assert.equal(addCarriesWork(reader(query)), false, query);
      assert.deepEqual(coldAdd(reader(query)), { kind: "dialog", cellar });
    }
  });

  test("H-78: 8 to 14 digits are a barcode in hand; nothing else is", () => {
    for (const code of ["01234567", "012345678905", "00012345678905"]) {
      const read = reader(`mode=bottle&barcode=${code}`);
      assert.equal(barcodeInHand(read), code);
      assert.deepEqual(coldAdd(read), { kind: "route" });
    }
    for (const code of [
      "",
      "1234567",
      "123456789012345",
      "12345678x",
      "-1234567",
    ]) {
      const read = reader(`mode=bottle&barcode=${code}`);
      assert.equal(barcodeInHand(read), undefined, code);
      assert.deepEqual(coldAdd(read), { kind: "dialog", cellar: undefined });
    }
    assert.equal(coldAdd(reader("mode=type&barcode=01234567")).kind, "import");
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

describe("coldAddLeave (F-207, V2-b-12)", () => {
  test("steps back only to a page this document showed, that is not /add", () => {
    assert.equal(
      coldAddLeave({ canGoBack: true, previous: "/cellars/c1" }),
      "back",
    );
  });

  test("a cold document (address bar) opens over Home instead of back()", () => {
    // The previous entry is another document: back() reloads it and the
    // dialog waiting for it is lost.
    assert.equal(coldAddLeave({ canGoBack: true, previous: null }), "home");
    assert.equal(coldAddLeave({ canGoBack: false, previous: null }), "home");
  });

  test("never steps back onto a stale /add capture (Replace photo)", () => {
    for (const previous of [
      "/add?cellar=c1&replaces=d1",
      "/add",
      "/add/import?mode=type",
    ]) {
      assert.equal(
        coldAddLeave({ canGoBack: true, previous }),
        "home",
        previous,
      );
    }
  });

  test("no in-app history: Home", () => {
    assert.equal(
      coldAddLeave({ canGoBack: false, previous: "/cellars" }),
      "home",
    );
  });
});

describe("the Add return (F-206, V2-b-11)", () => {
  test("Back to Add asks once for Add on the page it lands on", () => {
    assert.equal(takeAddReturn(), null);
    reopenAddOnReturn("c1");
    assert.deepEqual(takeAddReturn(), { cellar: "c1" });
    assert.equal(takeAddReturn(), null, "taken once");
    reopenAddOnReturn(undefined);
    assert.deepEqual(takeAddReturn(), {});
  });
});

describe("importStartOf (F-205, V2-fid-31)", () => {
  test("reads mode, cellar and name as the route does", () => {
    assert.deepEqual(importStartOf(reader("mode=type&cellar=c1&name=Rioja ")), {
      mode: "type",
      cellar: "c1",
      name: "Rioja",
    });
    assert.deepEqual(importStartOf(reader("mode=import")), { mode: "import" });
    // As `importModeOf`: anything but type is the spreadsheet.
    assert.deepEqual(importStartOf(reader("")), { mode: "import" });
    assert.deepEqual(importStartOf(reader("mode=type&cellar=&name=")), {
      mode: "type",
    });
  });
});
