/**
 * K2 · what a saved draft still needs, and the write that finishes it.
 * Drafts here are the demo seed's (`services/actors/scripts/demo-seed-data.ts`
 * `DRAFTS`), plus made-up ones for the other kinds.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  type DraftNeed,
  draftNeedOf,
} from "@cellar-assistant/contracts/draft-needs";
import { REQUIRED_ITEM_ATTRIBUTES } from "@cellar-assistant/contracts/items";
import { buildSchema, type DocumentNode, Kind, validate } from "graphql";
import { floorPaths } from "@/components/common/OnboardingWizard/draft-save";
import { entryPath, formLayout } from "@/components/item/itemFormLayout";
import { queryCostRule } from "../../../../api/src/limits.ts";
import { blockedWords } from "./FinishOneSheet";
import {
  addWords,
  changedInput,
  confirmInput,
  countLine,
  type Draft,
  draftAs,
  finishPlan,
  hasEdits,
  kindOf,
  kindSpec,
  menuMatchAria,
  menuMatchHref,
  menuMatchTitle,
  needsOf,
  orderRows,
  photoOf,
  restoreInput,
  rowAria,
  rowOf,
  statusLine,
  verbAria,
  whenLabel,
  withTyped,
} from "./needs";
import * as queries from "./queries";

const GARNACHA: Draft = {
  id: "11111111-1111-4111-8111-111111111111",
  itemType: "WINE",
  cellarId: "c-home",
  displayName: "Hillside Garnacha",
  displayMaker: "Demo Valley Cellars",
  draftFields: {
    name: "Hillside Garnacha",
    brandName: "Demo Valley Cellars",
    country: "SPAIN",
  },
  confirmedFields: ["name", "brandName"],
  vintageAnswer: "UNANSWERED",
  imageId: null,
};

const ROSE: Draft = {
  id: "22222222-2222-4222-8222-222222222222",
  itemType: "WINE",
  cellarId: "c-lake",
  displayName: "Dockside Rosé",
  displayMaker: null,
  draftFields: { name: "Dockside Rosé", attributes: { style: "ROSE" } },
  confirmedFields: ["name"],
  vintageAnswer: "UNANSWERED",
  imageId: null,
};

const COFFEE: Draft = {
  id: "33333333-3333-4333-8333-333333333333",
  itemType: "COFFEE",
  cellarId: "c-home",
  displayName: "Morning Field",
  displayMaker: null,
  draftFields: { name: "Morning Field", attributes: { roastLevel: "MEDIUM" } },
  confirmedFields: [],
  vintageAnswer: "UNANSWERED",
  imageId: null,
};

describe("needs: only what blocks landing (RA-11)", () => {
  test("a wine needs its style and vintage answer; maker and strength never queue", () => {
    assert.deepEqual(rowOf(GARNACHA).needs, ["style", "vintage"]);
    assert.deepEqual(rowOf(ROSE).needs, ["vintage"]);
  });

  test("a named coffee, beer or sake needs nothing: it can land, and so can a tea (R-102)", () => {
    assert.deepEqual(rowOf(COFFEE).needs, []);
    for (const type of ["BEER", "SAKE", "TEA"] as const) {
      assert.deepEqual(needsOf(type, { name: "x" }, "UNANSWERED"), []);
    }
    assert.deepEqual(needsOf("SPIRIT", { name: "x" }, "UNANSWERED"), ["style"]);
  });

  test("a draft without a name is still a row, titled by its kind", () => {
    const row = rowOf({ ...COFFEE, draftFields: {}, displayName: null });
    assert.equal(row.title, "New coffee");
    assert.deepEqual(row.needs, ["name"]);
    assert.equal(row.kind, "what");
    assert.equal(row.status, "What is it?");
    assert.equal(row.verb, "Finish");
  });

  test("the needs are exactly the server's floor: none left means it confirms", () => {
    for (const type of [
      "WINE",
      "BEER",
      "SPIRIT",
      "COFFEE",
      "SAKE",
      "TEA",
    ] as const) {
      const spec = kindSpec(type);
      const required = REQUIRED_ITEM_ATTRIBUTES[type].map((r) => r.field);
      assert.equal(
        spec.styleRequired,
        required.includes(spec.style.key),
        `${type}: style is a need exactly when the server requires it`,
      );
      // A wine's vintage answer is checked beside the list
      // (`requireItemAttributes`: a year, or null for NV).
      assert.equal(spec.vintage, type === "WINE", type);
      for (const field of required) {
        assert.ok(
          field === spec.style.key || field === "vintage",
          `${type}.${field} is a need`,
        );
      }
    }
  });

  test("R-102, R-103: the form, the sheet and the pane need the same, in the same words", () => {
    for (const type of [
      "WINE",
      "BEER",
      "SPIRIT",
      "COFFEE",
      "SAKE",
      "TEA",
    ] as const) {
      const spec = kindSpec(type);
      const layout = formLayout(type, "create");
      const style = `attributes.${spec.style.key}`;
      assert.deepEqual(
        floorPaths(layout).sort(),
        needsOf(type, {}, "UNANSWERED")
          .map((need) =>
            need === "style"
              ? style
              : need === "name"
                ? need
                : `attributes.${need}`,
          )
          .sort(),
        type,
      );
      const field = layout.find((entry) => entryPath(entry) === style);
      assert.equal(field?.label, spec.style.label, type);
    }
    assert.equal(
      blockedWords(["style"], "SPIRIT"),
      "Pick a type in Edit details.",
    );
    assert.equal(
      blockedWords(["style", "vintage"], "WINE"),
      "Pick a style in Edit details.",
    );
  });
});

describe("the list and the server agree on what a draft needs (qa2, D2)", () => {
  const PHOTO = "44444444-4444-4444-8444-444444444444";
  const MATCH = {
    type: "WINE",
    id: "55555555-5555-4555-8555-555555555555",
    confidence: 0.6,
  };
  const REASONS = {
    FAILED_PHOTO: { status: "FAILED", defaults: null },
    WHICH_ONE: {
      status: "NEEDS_DETAILS",
      defaults: {
        catalogCandidates: [
          MATCH,
          { ...MATCH, id: "66666666-6666-4666-8666-666666666666" },
        ],
      },
    },
    UNKNOWN_KIND: { status: "NEEDS_DETAILS", defaults: { name: "x" } },
    UNFINISHED: { status: "NEEDS_DETAILS", defaults: null },
  } as const;

  /** What the list says a draft needs, in the server's words. */
  const listed = (draft: Draft): DraftNeed | null => {
    const { kind, needs, nameInQuestion } = rowOf(draft);
    if (kind === "failed") return "PHOTO";
    if (kind === "which") return "SEVERAL_MATCHES";
    if (needs.includes("name")) return "NO_NAME";
    if (nameInQuestion && draft.imageId !== null) return "CHECK_NAME";
    if (draft.reason === "UNKNOWN_KIND" || needs.includes("style"))
      return "NO_KIND";
    if (needs.includes("vintage")) return "NO_YEAR";
    return draft.cellarId === null && draft.noCellar !== true
      ? "NO_CELLAR"
      : null;
  };

  test("over every kind, reason, field and answer", () => {
    const seen = new Set<DraftNeed | null>();
    const bools = [true, false];
    for (const itemType of [
      "WINE",
      "BEER",
      "SPIRIT",
      "COFFEE",
      "SAKE",
      "TEA",
    ] as const)
      for (const reason of [
        "FAILED_PHOTO",
        "WHICH_ONE",
        "UNKNOWN_KIND",
        "UNFINISHED",
      ] as const)
        for (const vintageAnswer of [
          "VINTAGE",
          "NON_VINTAGE",
          "UNANSWERED",
        ] as const)
          for (const named of bools)
            for (const styled of bools)
              for (const dated of bools)
                for (const imageId of [PHOTO, null])
                  for (const confirmed of bools)
                    for (const [cellarId, noCellar] of [
                      ["c-home", false],
                      [null, true],
                      [null, false],
                    ] as const) {
                      const draftFields = {
                        ...(named ? { name: "Demo" } : {}),
                        attributes: {
                          ...(styled
                            ? { [kindSpec(itemType).style.key]: "RED" }
                            : {}),
                          ...(dated ? { vintage: "2019-01-01" } : {}),
                        },
                      };
                      const draft: Draft = {
                        id: "11111111-1111-4111-8111-111111111111",
                        itemType,
                        cellarId,
                        noCellar,
                        displayName: named ? "Demo" : null,
                        displayMaker: null,
                        draftFields,
                        confirmedFields: confirmed ? ["name"] : [],
                        vintageAnswer,
                        imageId,
                        reason,
                      };
                      const { status, defaults } = REASONS[reason];
                      const server = draftNeedOf({
                        id: draft.id,
                        userId: PHOTO,
                        status,
                        itemType,
                        barcode: null,
                        barcodeType: null,
                        frontLabelImageId: imageId,
                        backLabelImageId: null,
                        defaults:
                          defaults === null ? null : JSON.stringify(defaults),
                        rawDefaults: null,
                        detectedItemType: null,
                        aiModel: null,
                        confidence: null,
                        lastReprocessResult: null,
                        readFailure: null,
                        createdAt: "2026-12-01T00:00:00.000Z",
                        updatedAt: "2026-12-01T00:00:00.000Z",
                        cellarId,
                        confirmedFields: draft.confirmedFields,
                        vintageAnswer,
                        displayName: draft.displayName,
                        displayMaker: null,
                        imageId,
                        draftFields: JSON.stringify(draftFields),
                        reopenCount: 0,
                        source: "capture",
                        quantity: 1,
                        noCellar,
                        placeId: null,
                        photoTakenAt: null,
                      });
                      assert.equal(
                        server,
                        listed(draft),
                        JSON.stringify(draft),
                      );
                      seen.add(server);
                    }
    assert.equal(seen.size, 8, "each need, and ready");
  });
});

describe("row kinds (H-14, FI-6): one reason, one status, one verb", () => {
  test("each reason reads as the board's status", () => {
    assert.equal(kindOf("WHICH_ONE", []), "which");
    assert.equal(kindOf("FAILED_PHOTO", ["name"]), "failed");
    assert.equal(kindOf("UNKNOWN_KIND", []), "what");
    assert.equal(kindOf("UNFINISHED", ["name"]), "what");
    assert.equal(kindOf("UNFINISHED", ["vintage"]), "new");
    assert.equal(kindOf(null, []), "new");
  });

  test("YC-15: one look-alike is one match, and asks if this is it", () => {
    const which = { ...COFFEE, reason: "WHICH_ONE" } as const;
    const status = (matchCount: number | null, need?: "SEVERAL_MATCHES") =>
      rowOf({ ...which, matchCount, need }).status;
    assert.equal(status(1, "SEVERAL_MATCHES"), "One match");
    assert.equal(status(1), "Is this it?");
    for (const n of [2, null]) {
      assert.equal(status(n, "SEVERAL_MATCHES"), "Several matches");
      assert.equal(status(n), "Which one?");
    }
  });

  test("a New row that can land says Add new; one that cannot says Finish", () => {
    const coffee = rowOf({ ...COFFEE, imageId: "f-1", reason: "UNFINISHED" });
    assert.equal(coffee.status, "New");
    assert.equal(coffee.verb, "Add new");
    // W1-8 (FR-11): the board adds as it is only a draft read from a label;
    // a typed one, whatever it holds, says Finish.
    const typed = rowOf({ ...COFFEE, reason: "UNFINISHED" });
    assert.equal(typed.status, "New");
    assert.equal(typed.verb, "Finish");
    const rose = rowOf({ ...ROSE, reason: "UNFINISHED" });
    assert.equal(rose.status, "New");
    assert.equal(rose.verb, "Finish");
  });

  test("a failed photo is titled by what went wrong, and retakes", () => {
    const row = rowOf({
      ...ROSE,
      reason: "FAILED_PHOTO",
      readFailure: "PHOTO",
    });
    assert.equal(row.title, "Too blurry to read");
    assert.equal(row.status, "Failed");
    assert.equal(row.verb, "Retake");
    assert.equal(row.detail, "");
  });

  test("F-79: a reader that failed is not a blurry photo", () => {
    // WALK-A-R2-1: the reader was unreachable; the camera said "Couldn't
    // read the label", and To finish must not blame the photo.
    const reader = rowOf({
      ...ROSE,
      reason: "FAILED_PHOTO",
      readFailure: "READER",
      imageId: "f-1",
    });
    // A failed read keeps only the label it was sent; no other draft
    // counts as read from it.
    const sent = { imageId: null, frontLabelImageId: "f-1" };
    assert.equal(photoOf({ ...sent, toFinishReason: "FAILED_PHOTO" }), "f-1");
    assert.equal(photoOf({ ...sent, toFinishReason: "UNFINISHED" }), null);
    // CAPTURE-11: with its photo kept, it waits, to be read again.
    assert.equal(reader.title, "Photo not read yet");
    assert.equal(reader.verb, "Try again");
    // A failure stored before the reason was kept says no more than it knows.
    for (const readFailure of [null, undefined]) {
      assert.equal(
        rowOf({ ...ROSE, reason: "FAILED_PHOTO", readFailure }).title,
        "Couldn't read the label",
      );
    }
    assert.equal(
      rowAria(reader, "Today"),
      "Photo not read yet, Waiting, Today. Try again",
    );
  });

  test("the meta line is kind · style · maker (R-108); a name read but unconfirmed is in question", () => {
    assert.match(rowOf(ROSE).detail, /^Wine · Ros/);
    assert.equal(rowOf(GARNACHA).detail, "Wine · Demo Valley Cellars");
    // A kind nobody has said yet is not claimed.
    assert.doesNotMatch(
      rowOf({ ...ROSE, reason: "UNKNOWN_KIND" }).detail,
      /Wine/,
    );
    assert.equal(rowOf(GARNACHA).nameInQuestion, false);
    assert.equal(rowOf(COFFEE).nameInQuestion, true);
  });

  test("order: Which one?, then drafts newest first, then failed (W-8: stable)", () => {
    const rows = [
      rowOf({ ...ROSE, id: "a", reason: "FAILED_PHOTO" }),
      rowOf({ ...COFFEE, id: "b", reason: "UNFINISHED" }),
      rowOf({ ...GARNACHA, id: "c", reason: "WHICH_ONE" }),
      rowOf({ ...COFFEE, id: "d", reason: "UNKNOWN_KIND" }),
    ];
    assert.deepEqual(
      orderRows(rows).map((row) => row.draft.id),
      ["c", "b", "d", "a"],
    );
  });

  test("the count line, and when", () => {
    assert.equal(countLine(5, 1), "5 to finish · 1 reading");
    assert.equal(countLine(1, 0), "1 to finish");
    const now = new Date(Date.UTC(2026, 11, 7, 15)).getTime();
    assert.equal(
      whenLabel(new Date(Date.UTC(2026, 11, 7, 1)).toISOString(), now),
      "Today",
    );
    assert.equal(
      whenLabel(new Date(Date.UTC(2026, 11, 6, 23)).toISOString(), now),
      "Yesterday",
    );
    assert.equal(
      whenLabel(new Date(Date.UTC(2026, 11, 5, 9)).toISOString(), now),
      "2 days ago",
    );
    assert.equal(
      whenLabel(new Date(Date.UTC(2026, 10, 24)).toISOString(), now),
      "Nov 24",
    );
    assert.equal(
      whenLabel(new Date(Date.UTC(2025, 10, 24)).toISOString(), now),
      "Nov 24, 2025",
    );
    assert.equal(whenLabel(null, now), "Today");
  });
});

describe("the board's words (W1-9, FR-11)", () => {
  test("each verb's name", () => {
    const typed = rowOf({ ...COFFEE, reason: "UNFINISHED" });
    assert.equal(verbAria(typed), "Finish Morning Field");
    const read = rowOf({ ...COFFEE, imageId: "f-1", reason: "UNFINISHED" });
    assert.equal(verbAria(read), "Add new · Morning Field");
    const failed = rowOf({ ...ROSE, reason: "FAILED_PHOTO" });
    assert.equal(verbAria(failed), "Retake this photo");
  });
});

/**
 * F-30 (QACHECK-3): a row's name is its visible text in order (title,
 * detail, status, day), so it no longer drops the age ("New · 4 days ago").
 */
describe("a row's name carries what the row shows (F-30)", () => {
  test("title, detail, status and day; a failed photo adds Retake", () => {
    const typed = rowOf({ ...COFFEE, reason: "UNFINISHED" });
    const detail = (row: { detail: string }) =>
      row.detail === "" ? "" : `${row.detail}, `;
    assert.equal(
      rowAria(typed, "4 days ago"),
      `Morning Field, ${detail(typed)}New, 4 days ago`,
    );
    const which = rowOf({ ...ROSE, reason: "WHICH_ONE" });
    assert.equal(
      rowAria(which, "Today"),
      `Dockside Rosé, ${detail(which)}Which one?, Today`,
    );
    const what = rowOf({ ...ROSE, reason: "UNKNOWN_KIND" });
    assert.equal(
      rowAria(what, "Yesterday"),
      `Dockside Rosé, ${detail(what)}What is it?, Yesterday`,
    );
    const failed = rowOf({
      ...ROSE,
      reason: "FAILED_PHOTO",
      readFailure: "PHOTO",
    });
    assert.equal(
      rowAria(failed, "Today"),
      `Too blurry to read, ${detail(failed)}Failed, Today. Retake`,
    );
  });

  test("F-73: a verb drawn inside the row ends its name", () => {
    const typed = rowOf({ ...ROSE, reason: "UNFINISHED" });
    const name = rowAria(typed, "4 days ago", typed.verb);
    assert.ok(name.startsWith(rowAria(typed, "4 days ago")), name);
    assert.ok(name.endsWith(`, ${typed.verb}`), name);
    const failed = rowOf({ ...ROSE, reason: "FAILED_PHOTO" });
    assert.equal(
      rowAria(failed, "Today", failed.verb),
      rowAria(failed, "Today"),
    );
  });

  test("F-73: the menu-match row's name keeps Menu and its day, then Confirm", () => {
    const match = {
      menuScanId: "s1",
      placeName: "Lakeside Tap House",
      count: 2,
      latestAt: "2026-11-17T12:00:00Z",
    };
    assert.equal(
      menuMatchAria(match, "Nov 17"),
      "2 menu matches to confirm · Lakeside Tap House, Menu, Nov 17, Confirm",
    );
    assert.equal(
      menuMatchAria(match, ""),
      "2 menu matches to confirm · Lakeside Tap House, Menu, Confirm",
    );
  });

  test("every visible word is in the name, in order", () => {
    for (const reason of ["UNFINISHED", "WHICH_ONE", "FAILED_PHOTO"] as const) {
      const row = rowOf({ ...ROSE, reason });
      const when = "4 days ago";
      const shown = [row.title, row.detail, statusLine(row.status, when)]
        .join(" ")
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim()
        .toLowerCase();
      const name = rowAria(row, when)
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim()
        .toLowerCase();
      assert.ok(name.startsWith(shown), `${name} / ${shown}`);
    }
  });

  test("before the browser knows the day, the name has no day", () => {
    const typed = rowOf({ ...COFFEE, reason: "UNFINISHED" });
    assert.doesNotMatch(rowAria(typed, ""), /, $|,\s*,/);
    assert.match(rowAria(typed, ""), /New$/);
  });

  test("without a day the board's shorter names stand (the caller's own stream moves it)", () => {
    assert.equal(
      rowAria(rowOf({ ...COFFEE, reason: "UNFINISHED" })),
      "Morning Field, New",
    );
    assert.equal(
      rowAria(rowOf({ ...ROSE, reason: "FAILED_PHOTO", readFailure: "PHOTO" })),
      "Too blurry to read. Retake",
    );
    assert.equal(
      rowAria(rowOf({ ...ROSE, reason: "WHICH_ONE" })),
      "Dockside Rosé, which one is it",
    );
  });
});

describe("menu matches (L73)", () => {
  test("a scan's row: n menu matches to confirm · place, to its page", () => {
    const match = {
      menuScanId: "s-1",
      placeName: "Demo Bar",
      count: 2,
      latestAt: "2026-12-07T09:00:00Z",
    };
    assert.equal(menuMatchTitle(match), "2 menu matches to confirm · Demo Bar");
    assert.equal(
      menuMatchTitle({ ...match, count: 1, placeName: null }),
      "1 menu match to confirm",
    );
    assert.equal(menuMatchHref(match), "/map/scans/s-1");
  });
});

describe("whenLabel: the viewer's own day (C-2, FR-17)", () => {
  test("no day before the browser knows the clock", () => {
    assert.equal(whenLabel("2026-12-07T09:00:00Z", null), "");
    assert.equal(statusLine("New", ""), "New");
    assert.equal(statusLine("New", "Today"), "New · Today");
  });

  test("an evening in a US zone: earlier today is Today, not Yesterday", () => {
    const zone = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      // Saved Monday 3 pm PST (23:00 UTC), seen Monday 6 pm (02:00 UTC Tue).
      const now = new Date("2026-12-08T02:00:00Z").getTime();
      assert.equal(whenLabel("2026-12-07T23:00:00Z", now), "Today");
      // Sunday 11 pm PST is Yesterday, though UTC calls it the same day.
      assert.equal(
        whenLabel(
          "2026-12-07T07:00:00Z",
          new Date("2026-12-07T09:00:00Z").getTime(),
        ),
        "Yesterday",
      );
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });
});

describe("finishPlan", () => {
  test("a style without the vintage keeps the wine waiting", () => {
    const plan = finishPlan(GARNACHA, { style: "RED" });
    assert.equal(plan.complete, false);
    assert.deepEqual(plan.needs, ["vintage"]);
    assert.ok(plan.save.confirmedFields.includes("style"));
  });

  test("filling every need completes it; NV is an explicit null vintage", () => {
    const plan = finishPlan(ROSE, { vintage: "NV" });
    assert.equal(plan.complete, true);
    assert.equal(plan.save.vintageAnswer, "NON_VINTAGE");
    const input = confirmInput(plan);
    assert.equal("name" in input, false, "VM-2: not typed here");
    assert.equal(input.attributes.vintage, null);
  });

  test("VM-2: Add sends a name only when it was typed here", () => {
    const sent = (draft: Draft, edits: Parameters<typeof finishPlan>[1]) =>
      confirmInput(finishPlan(draft, edits)).name;
    assert.equal(sent(ROSE, { name: "Dockside Rosé" }), undefined);
    assert.equal(sent(ROSE, { name: "Harbour Rosé" }), "Harbour Rosé");
    const typed = withTyped(ROSE, { name: "Harbour Rosé" });
    assert.equal(sent(typed, {}), "Harbour Rosé");
    assert.equal(sent(withTyped(ROSE, { quantity: 2 }), {}), undefined);
    // One the draft has no name for is always this page's.
    assert.equal(sent({ ...ROSE, draftFields: {} }, { name: "Mine" }), "Mine");
  });

  test("R-191: another kind takes only what both kinds answer alike", () => {
    const wine: Draft = {
      ...ROSE,
      draftFields: {
        name: "Demo",
        brandName: "Demo Maker",
        attributes: {
          style: "RED",
          vintage: "2015-01-01",
          region: "Margaux",
          alcoholContentPercentage: 13,
        },
      },
      confirmedFields: ["name", "style", "vintage"],
      vintageAnswer: "VINTAGE",
    };
    const beer = finishPlan(draftAs(wine, "BEER"), {});
    assert.deepEqual(beer.save.fields, {
      name: "Demo",
      brandName: "Demo Maker",
      attributes: { vintage: "2015-01-01", alcoholContentPercentage: 13 },
    });
    assert.deepEqual(beer.save.confirmedFields, ["name", "vintage"]);
    const coffee = draftAs(wine, "COFFEE");
    assert.equal(coffee.vintageAnswer, "UNANSWERED");
    assert.deepEqual(coffee.confirmedFields, ["name"]);
    const sake: Draft = {
      ...ROSE,
      itemType: "SAKE",
      draftFields: { name: "Demo", attributes: { category: "JUNMAI" } },
    };
    assert.deepEqual(draftAs(sake, "TEA").draftFields, { name: "Demo" });
    assert.equal(draftAs(sake, "SAKE"), sake);
  });

  test("VN-6: going in no cellar, it is added to the catalog, with no count", () => {
    const three = { ...ROSE, quantity: 3 };
    assert.equal(addWords(three, null), "Add to catalog");
    assert.equal(addWords(three, "c-lake"), "Add 3 bottles");
    assert.equal(addWords(ROSE, undefined), "Add a bottle");
    assert.match(rowOf(three).detail, /3 bottles/);
    assert.doesNotMatch(
      rowOf({ ...three, cellarId: null, noCellar: true }).detail,
      /bottles/,
    );
  });

  test("blank edits change nothing, confirm nothing, and are not edits", () => {
    const plan = finishPlan(COFFEE, { name: "  ", style: "" });
    assert.deepEqual(plan.save.fields, COFFEE.draftFields);
    assert.deepEqual(plan.save.confirmedFields, []);
    assert.equal(hasEdits({ name: "  ", style: "" }), false);
    assert.equal(hasEdits({ vintage: "NV" }), true);
  });

  test("F-37: tapped suggestions are written and confirmed; the vintage never is", () => {
    const plan = finishPlan(GARNACHA, {
      suggested: {
        country: "FRANCE",
        "attributes.style": "RED",
        "attributes.vintage": "2019-01-01",
        brandName: " ",
      },
    });
    assert.equal(plan.save.fields.country, "FRANCE");
    assert.equal(plan.save.fields.brandName, "Demo Valley Cellars");
    assert.equal(plan.save.fields.attributes?.style, "RED");
    assert.equal(plan.save.fields.attributes?.vintage, undefined);
    assert.ok(plan.save.confirmedFields.includes("country"));
    assert.ok(plan.save.confirmedFields.includes("style"));
    assert.equal(plan.save.confirmedFields.includes("vintage"), false);
    assert.deepEqual(plan.needs, ["vintage"]);
    assert.equal(hasEdits({ suggested: { country: "FRANCE" } }), true);
    assert.equal(hasEdits({ suggested: {} }), false);
  });

  test("an accepted name is marked confirmed", () => {
    const plan = finishPlan(COFFEE, { name: "Morning Field" });
    assert.deepEqual(plan.save.confirmedFields, ["name"]);
  });

  test("writes stay on the draft's own cellar: the save and the confirm name it", () => {
    const plan = finishPlan(GARNACHA, { style: "RED", vintage: 2019 });
    assert.equal(plan.save.cellarId, "c-home");
    assert.equal(plan.complete, true);
    const input = confirmInput(plan) as Record<string, unknown>;
    assert.equal(input.cellarId, "c-home");
    assert.equal(confirmInput(plan, null).cellarId, null);
    // VH-11: said as a pick, so its Undo still says so.
    assert.equal(confirmInput(plan, null).noCellar, true);
    assert.equal("noCellar" in confirmInput(plan, "c-lake"), false);
    assert.equal("cellarItemId" in input, false);
    assert.equal(
      input.attributes && (input.attributes as { vintage: string }).vintage,
      "2019-01-01",
    );
  });

  test("VM-2, WM-5: only what was changed here goes, a typed name with its fields", () => {
    const onboardingId = ROSE.id;
    assert.deepEqual(changedInput(ROSE, { quantity: 3 }), {
      onboardingId,
      quantity: 3,
    });
    assert.deepEqual(changedInput(ROSE, { cellarId: null }), {
      onboardingId,
      cellarId: null,
      noCellar: true,
    });
    const { fields, confirmedFields, vintageAnswer } = restoreInput(ROSE);
    for (const typed of [{ nameTyped: true }, { detailsTyped: true }]) {
      assert.deepEqual(changedInput({ ...ROSE, ...typed, quantity: 5 }, {}), {
        onboardingId,
        fields,
        confirmedFields,
        vintageAnswer,
      });
    }
  });

  test("Undo puts back exactly what was saved before", () => {
    assert.deepEqual(restoreInput(ROSE), {
      onboardingId: ROSE.id,
      cellarId: "c-lake",
      noCellar: false,
      // LB42: it answers no match.
      fields: { ...(ROSE.draftFields as object), noneOfThese: false },
      confirmedFields: ["name"],
      vintageAnswer: "UNANSWERED",
    });
  });
});

describe("drafts documents stay under the API's row limit", () => {
  const schema = buildSchema(
    readFileSync(
      fileURLToPath(
        new URL(
          "../../../../../packages/schema/schema.graphql",
          import.meta.url,
        ),
      ),
      "utf8",
    ),
  );
  const operations = Object.entries(queries).filter(
    (entry): entry is [string, DocumentNode] =>
      typeof entry[1] === "object" &&
      entry[1] !== null &&
      (entry[1] as { kind?: unknown }).kind === Kind.DOCUMENT &&
      (entry[1] as DocumentNode).definitions.some(
        (d) => d.kind === Kind.OPERATION_DEFINITION,
      ),
  );
  test("there are documents to check", () => {
    assert.ok(operations.length >= 5, `found ${operations.length}`);
  });
  for (const [name, document] of operations) {
    test(name, () => {
      assert.deepEqual(
        validate(schema, document, [queryCostRule()]).map((e) => e.message),
        [],
      );
    });
  }
});
