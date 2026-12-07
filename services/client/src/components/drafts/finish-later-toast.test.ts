/**
 * F-21 (C-7): "Finish later" keeps a draft in To finish. Its toast offers
 * View only when the app is not already landing on /to-finish, and says
 * View — the word Add uses — wherever a draft is kept or a line is added
 * (the menu-line sheet said "Open").
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { finishLaterToast } from "@/components/common/OnboardingWizard/draft-save";

describe("the Finish later toast's action (F-21)", () => {
  test("no View when the app lands on To finish anyway", () => {
    const toast = finishLaterToast({
      cellarName: undefined,
      resumeHref: "/add?draft=d1&type=WINE",
      landsOn: "/to-finish",
    });
    assert.equal(toast.message, "Kept in To finish");
    assert.equal(toast.action, null);
  });

  test("View to To finish when the app goes elsewhere (a cellar, a place)", () => {
    for (const landsOn of ["/cellars/c1/items", undefined]) {
      assert.deepEqual(finishLaterToast({ landsOn }).action, {
        label: "View",
        href: "/to-finish",
      });
    }
  });

  test("the menu-line sheet uses the same toast and says View, never Open", () => {
    const source = readFileSync(
      new URL("../menu-lines/MenuLineDraftSheet.tsx", import.meta.url),
      "utf8",
    );
    assert.ok(source.includes("finishLaterToast("), "uses finishLaterToast");
    assert.ok(!source.includes('actionLabel: "Open"'), 'says "Open"');
  });

  test("Add passes where it lands, so no cellar means no View (F-35)", () => {
    const source = readFileSync(
      new URL("../common/OnboardingWizard/ItemOnboarding.tsx", import.meta.url),
      "utf8",
    );
    const call = source.slice(source.indexOf("finishLaterToast({"));
    assert.match(
      call.slice(0, call.indexOf("});")),
      /landsOn/,
      "finishLaterToast is told where the app lands",
    );
    assert.match(source, /action === null/, "a null action shows no View");
  });
});
