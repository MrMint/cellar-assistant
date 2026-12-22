/**
 * F-151 (home F-61, W-a-9): the phone's picked where trigger ("You're at
 * Home Cellar ▾") is a control, so it keeps a 3:1 outline like the desktop
 * popover's anchor does, rather than reading as bare text.
 *
 * F-158 (H5C-me-1, FR-1): the where sheet's "Near you" distances follow the
 * Units setting (Km / Mi), so the setting reaches this screen.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { WHERE_TRIGGER, whereSheetDistance } from "./WhereBlock";

const words = WHERE_TRIGGER.split(/\s+/);

describe("WhereBlock: the picked trigger is outlined (F-151)", () => {
  test("a 1 px edge-2 outline (3:1) and a 44 target", () => {
    assert.ok(words.includes("border"));
    assert.ok(words.includes("border-edge-2"));
    assert.ok(words.includes("min-h-11"));
  });

  test("padded inside its outline, not hung past the column by -mx-1", () => {
    assert.ok(words.includes("px-3"));
    assert.ok(!words.includes("-mx-1"));
  });
});

describe("WhereSheet: distances follow the Units setting (F-158)", () => {
  test("km by default, miles when chosen", () => {
    assert.match(whereSheetDistance(350, "km"), /^350\sm$/);
    assert.match(whereSheetDistance(1200, "km"), /^1\.2\skm$/);
    assert.match(whereSheetDistance(1609.344, "mi"), /^1\.0\smi$/);
  });

  test("the sheet reads the device's units", () => {
    const source = readFileSync(new URL("./WhereBlock.tsx", import.meta.url), {
      encoding: "utf8",
    });
    const sheet = source.slice(source.indexOf("export function WhereSheet"));
    assert.match(sheet, /useUnits\(\)/);
    assert.match(sheet, /whereSheetDistance\(node\.distanceMeters, units\)/);
  });
});

describe("WhereBlock: Rate a drink here on a narrow phone (R-273)", () => {
  test("its star is left out until 375 px, where star and words have room", () => {
    const source = readFileSync(new URL("./WhereBlock.tsx", import.meta.url), {
      encoding: "utf8",
    });
    // Tailwind's max- is exclusive: max-[375px] stops at 374.
    const hiddenBelow = /NO_ROOM_FOR_ICON = "max-\[(\d+)px\]:hidden"/.exec(
      source,
    );
    assert.equal(Number(hiddenBelow?.[1]), 375);
  });
});
