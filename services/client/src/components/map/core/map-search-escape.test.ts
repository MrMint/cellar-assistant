/**
 * F-192 (V2-b-3): Esc in the empty /map search field leaves it (blurs), as
 * the list page's field does; with text, Esc is the field's own (it empties).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { leaveEmptySearchOnEscape } from "./MapSearchRow";

function fakeEvent(key: string, value: string | null) {
  let blurred = false;
  let prevented = false;
  const target =
    value === null
      ? { tagName: "BUTTON" }
      : {
          tagName: "INPUT",
          value,
          blur: () => {
            blurred = true;
          },
        };
  return {
    event: {
      key,
      target,
      preventDefault: () => {
        prevented = true;
      },
    },
    result: () => ({ blurred, prevented }),
  };
}

describe("the /map search field's Esc (F-192)", () => {
  test("Esc in the empty field blurs it", () => {
    const { event, result } = fakeEvent("Escape", "");
    leaveEmptySearchOnEscape(event);
    assert.deepEqual(result(), { blurred: true, prevented: true });
  });
  test("Esc with text leaves the field to empty itself", () => {
    const { event, result } = fakeEvent("Escape", "wine bar");
    leaveEmptySearchOnEscape(event);
    assert.deepEqual(result(), { blurred: false, prevented: false });
  });
  test("other keys and other targets are untouched", () => {
    const a = fakeEvent("a", "");
    leaveEmptySearchOnEscape(a.event);
    assert.deepEqual(a.result(), { blurred: false, prevented: false });
    const b = fakeEvent("Escape", null);
    leaveEmptySearchOnEscape(b.event);
    assert.deepEqual(b.result(), { blurred: false, prevented: false });
  });
});
