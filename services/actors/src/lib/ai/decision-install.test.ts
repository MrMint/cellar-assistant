/**
 * The decision tables stay whole, and `installDeciders` meters every seam
 * under its own name — or puts every seam back to unconfigured.
 *
 *   bun run --bun vitest run src/lib/ai/decision-install.test.ts
 */
import type { ActorError, Ctx } from "@cellar-assistant/contracts";
import { afterEach, describe, expect, it } from "vitest";
import type { ModelReserveInput } from "../../actors/budget-actor.ts";
import {
  DECISION_SEAM_NAMES,
  GENERATIVE_SEAMS,
} from "../../actors/budget-actor.ts";
import { getLabelDecider, getPhotoDecider } from "../decisions.ts";
import type { ModelBudget } from "./budget.ts";
import type { Decider, DecisionBuilder } from "./decider-types.ts";
import { flavourTagsDecision } from "./decision/flavour-tags.ts";
import { itemDefaultsDecision } from "./decision/item-defaults.ts";
import { itemSuggestionsDecision } from "./decision/item-suggestions.ts";
import { menuMatchDecision } from "./decision/menu-match.ts";
import { placeReviewDecision } from "./decision/place-review.ts";
import { recipePhotoDecision } from "./decision/recipe-photo.ts";
import {
  BACKS,
  DECISION_IMPLS,
  DECISION_SEAMS,
  installDeciders,
} from "./decision-install.ts";

const ctx: Ctx = {
  viewerId: "11111111-1111-4111-8111-111111111111",
  kind: "user",
  requestId: "r-1",
};

const decider: Decider = {
  name: "gemini-decisions",
  decide: async () => ({
    answers: {},
    inputTokens: 10,
    model: "gemini-decision-1",
  }),
};

const recordingBudget = (): {
  budget: ModelBudget;
  reserved: ModelReserveInput[];
} => {
  const reserved: ModelReserveInput[] = [];
  return {
    reserved,
    budget: {
      reserve: async (_c, input) => {
        reserved.push(input);
        return {
          allowed: true,
          effectiveCostCents: 0,
          currentSpendCents: 0,
          limitCents: 500,
          requestCount: 0,
          freeTierLimit: 0,
          isEnabled: true,
          reason: "charged",
          usageId: "u-1",
        };
      },
      settle: async () => {},
      release: async () => {},
    },
  };
};

afterEach(() => {
  installDeciders(null);
});

describe("the decision tables", () => {
  it("DECISION_SEAMS has exactly the nine decision seams", () => {
    expect(Object.keys(DECISION_SEAMS).sort()).toEqual(
      [...DECISION_SEAM_NAMES].sort(),
    );
    expect(DECISION_SEAM_NAMES).toHaveLength(9);
  });

  it("BACKS names generative seams, one each, and DECISION_IMPLS covers exactly those", () => {
    const backed = Object.values(BACKS);
    for (const seam of backed) {
      expect(GENERATIVE_SEAMS as readonly string[]).toContain(seam);
    }
    expect(new Set(backed).size).toBe(backed.length);
    expect(Object.keys(DECISION_IMPLS).sort()).toEqual([...backed].sort());
    // The three direct seams back nothing (L19).
    expect(
      DECISION_SEAM_NAMES.filter((seam) => BACKS[seam] === undefined).sort(),
    ).toEqual([
      "duplicate_decision",
      "flavour_profile_decision",
      "photo_decision",
    ]);
  });

  it("every builder is still a stub that declines (wave 2 fills them)", () => {
    const deps = {
      decider: () => () => decider,
      generative: null,
      loadImages: async () => [],
    };
    const builders: DecisionBuilder<unknown>[] = [
      // labelread: needs the generative read, so declines without it (L18).
      itemDefaultsDecision,
      menuMatchDecision,
      placeReviewDecision,
      // verifiers: wraps the generative extraction, so declines without it (L18).
      recipePhotoDecision,
    ];
    for (const build of builders) expect(build(deps)).toBeNull();
    for (const seam of GENERATIVE_SEAMS) {
      // labelread: `item_suggestions` needs no generative provider (L26).
      if (seam === "item_suggestions") continue;
      // verifiers: nor does `flavour_tags` (L18).
      if (seam === "flavour_tags") continue;
      expect(DECISION_IMPLS[seam]?.tryInstall(deps) ?? false, seam).toBe(false);
    }
  });

  it("item_suggestions builds with no generative provider (L18, L26)", () => {
    const deps = {
      decider: () => () => decider,
      generative: null,
      loadImages: async () => [],
    };
    expect(typeof itemSuggestionsDecision(deps)).toBe("function");
  });

  it("flavour_tags builds with no generative provider (L18)", () => {
    const deps = {
      decider: () => () => decider,
      generative: null,
      loadImages: async () => [],
    };
    expect(typeof flavourTagsDecision(deps)).toBe("function");
  });
});

describe("installDeciders", () => {
  it("meters every seam under its own name and attribution", async () => {
    const { budget, reserved } = recordingBudget();
    const factory = installDeciders(decider, budget);
    expect(factory).not.toBeNull();
    for (const seam of DECISION_SEAM_NAMES) {
      await factory?.(seam)(ctx).decide({ input: [], questions: {} });
    }
    expect(reserved.map((r) => r.seam)).toEqual([...DECISION_SEAM_NAMES]);
    expect(reserved.map((r) => r.entityType)).toEqual(
      DECISION_SEAM_NAMES.map(
        (seam) => (DECISION_SEAMS[seam] as { entityType?: string }).entityType,
      ),
    );
    // The setters got metered deciders too.
    await getLabelDecider()(ctx).decide({ input: [], questions: {} });
    expect(reserved.at(-1)?.seam).toBe("label_decision");
  });

  it("with no decider, puts every slot back to unconfigured", async () => {
    installDeciders(decider, recordingBudget().budget);
    expect(installDeciders(null)).toBeNull();
    const error = await getPhotoDecider()(ctx)
      .decide({ input: [], questions: {} })
      .catch((e: unknown) => e);
    expect((error as ActorError).reason).toBe("AI_UNCONFIGURED");
  });
});
