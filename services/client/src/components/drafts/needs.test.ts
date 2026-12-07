/**
 * K2 · what a saved draft still needs, and the write that finishes it.
 * Drafts here are the demo seed's (`services/actors/scripts/demo-seed-data.ts`
 * `DRAFTS`), plus made-up ones for the other kinds.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { REQUIRED_ITEM_ATTRIBUTES } from "@cellar-assistant/contracts/items";
import { buildSchema, type DocumentNode, Kind, validate } from "graphql";
import { queryCostRule } from "../../../../api/src/limits.ts";
import {
  confirmInput,
  countLine,
  type Draft,
  finishPlan,
  hasEdits,
  kindOf,
  kindSpec,
  needsOf,
  orderRows,
  restoreInput,
  rowOf,
  whenLabel,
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

  test("a named coffee, tea, beer or sake needs nothing: it can land", () => {
    assert.deepEqual(rowOf(COFFEE).needs, []);
    for (const type of ["TEA", "BEER", "SAKE"] as const) {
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

  test("a New row that can land says Add new; one that cannot says Finish", () => {
    const coffee = rowOf({ ...COFFEE, reason: "UNFINISHED" });
    assert.equal(coffee.status, "New");
    assert.equal(coffee.verb, "Add new");
    const rose = rowOf({ ...ROSE, reason: "UNFINISHED" });
    assert.equal(rose.status, "New");
    assert.equal(rose.verb, "Finish");
  });

  test("a failed photo is titled by what went wrong, and retakes", () => {
    const row = rowOf({ ...ROSE, reason: "FAILED_PHOTO" });
    assert.equal(row.title, "Too blurry to read");
    assert.equal(row.status, "Failed");
    assert.equal(row.verb, "Retake");
    assert.equal(row.detail, "");
  });

  test("the meta line is style · maker; a name read but unconfirmed is in question", () => {
    assert.match(rowOf(ROSE).detail, /^Ros/);
    assert.equal(rowOf(GARNACHA).detail, "Demo Valley Cellars");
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
    assert.equal(input.name, "Dockside Rosé");
    assert.equal(input.attributes.vintage, null);
  });

  test("blank edits change nothing, confirm nothing, and are not edits", () => {
    const plan = finishPlan(COFFEE, { name: "  ", style: "" });
    assert.deepEqual(plan.save.fields, COFFEE.draftFields);
    assert.deepEqual(plan.save.confirmedFields, []);
    assert.equal(hasEdits({ name: "  ", style: "" }), false);
    assert.equal(hasEdits({ vintage: "NV" }), true);
  });

  test("an accepted name is marked confirmed", () => {
    const plan = finishPlan(COFFEE, { name: "Morning Field" });
    assert.deepEqual(plan.save.confirmedFields, ["name"]);
  });

  test("writes stay on the draft's own cellar: the save names it, the confirm names none", () => {
    const plan = finishPlan(GARNACHA, { style: "RED", vintage: 2019 });
    assert.equal(plan.save.cellarId, "c-home");
    assert.equal(plan.complete, true);
    const input = confirmInput(plan) as Record<string, unknown>;
    assert.equal("cellarId" in input, false);
    assert.equal("cellarItemId" in input, false);
    assert.equal(
      input.attributes && (input.attributes as { vintage: string }).vintage,
      "2019-01-01",
    );
  });

  test("Undo puts back exactly what was saved before", () => {
    assert.deepEqual(restoreInput(ROSE), {
      onboardingId: ROSE.id,
      cellarId: "c-lake",
      fields: ROSE.draftFields,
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
