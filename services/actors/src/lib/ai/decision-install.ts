/**
 * Installing the decider (decisions build, part A.5; L4, L5, L18).
 *
 * Two tables, beside `install.ts`'s `SEAMS` rather than inside it, so the
 * generative seams' `ProviderFor` shape is untouched:
 *
 *  - {@link DECISION_SEAMS}, one row per decision seam: its spend
 *    attribution and the setter its metered decider goes into
 *    (`../decisions.ts`). Keyed by `DecisionSeam`, so a tenth seam is a
 *    compile error until it has a row.
 *  - {@link DECISION_IMPLS}, one row per *moved* generative seam: the
 *    builder (`./decision/<seam>.ts`) for its decision-backed implementation,
 *    and the generative seam's own setter to install it with.
 *
 * {@link BACKS} says which generative seam each moved decision seam serves.
 * It is static and read by `services/api/src/model-backed-fields.test.ts`
 * (L19): a decision seam called only from inside a builder is reached when
 * the generative seam it backs is.
 */
import type {
  DecisionSeam,
  GenerativeSeam,
} from "../../actors/budget-actor.ts";
import { DECISION_SEAM_NAMES } from "../../actors/budget-actor.ts";
import {
  setDuplicateDecider,
  setFlavourProfileDecider,
  setFlavourTagDecider,
  setLabelDecider,
  setMenuMatchDecider,
  setPhotoDecider,
  setPlaceReviewDecider,
  setRecipeDecider,
  setSuggestionDecider,
  unconfiguredDecider,
} from "../decisions.ts";
import { setFlavourTagSuggester } from "../flavour-tags.ts";
import { setItemDefaultsProvider } from "../item-defaults.ts";
import { setItemSuggestionsProvider } from "../item-suggestions.ts";
import { setMenuMatchVerifier } from "../menu-ai.ts";
import { setPlaceReviewer } from "../place-review.ts";
import { setRecipePhotoExtractor } from "../recipe-photo-ai.ts";
import type { ModelBudget } from "./budget.ts";
import { meteredDeciderFor } from "./budget.ts";
import type {
  Decider,
  DecisionBuilder,
  MeteredDecider,
} from "./decider-types.ts";
import { flavourTagsDecision } from "./decision/flavour-tags.ts";
import { itemDefaultsDecision } from "./decision/item-defaults.ts";
import { itemSuggestionsDecision } from "./decision/item-suggestions.ts";
import { menuMatchDecision } from "./decision/menu-match.ts";
import { placeReviewDecision } from "./decision/place-review.ts";
import { recipePhotoDecision } from "./decision/recipe-photo.ts";

export type DecisionSeamSpec = {
  /** `api_usage_log.entity_type` for this seam's spend, when it has one. */
  readonly entityType?: string;
  readonly install: (decider: MeteredDecider) => void;
};

export const DECISION_SEAMS = {
  photo_decision: {
    install: (decider) => setPhotoDecider(decider),
  },
  label_decision: {
    entityType: "item_onboarding",
    install: (decider) => setLabelDecider(decider),
  },
  suggestion_decision: {
    entityType: "item_onboarding",
    install: (decider) => setSuggestionDecider(decider),
  },
  menu_match_decision: {
    entityType: "place_menu_item",
    install: (decider) => setMenuMatchDecider(decider),
  },
  place_review_decision: {
    entityType: "place",
    install: (decider) => setPlaceReviewDecider(decider),
  },
  flavour_tag_decision: {
    entityType: "check_in",
    install: (decider) => setFlavourTagDecider(decider),
  },
  flavour_profile_decision: {
    entityType: "item",
    install: (decider) => setFlavourProfileDecider(decider),
  },
  duplicate_decision: {
    entityType: "item_onboarding",
    install: (decider) => setDuplicateDecider(decider),
  },
  recipe_decision: {
    entityType: "recipe",
    install: (decider) => setRecipeDecider(decider),
  },
} satisfies Record<DecisionSeam, DecisionSeamSpec>;

/**
 * L19: the generative seam each moved decision seam serves. The three direct
 * seams (`photo_`, `flavour_profile_`, `duplicate_decision`) back none: an
 * actor reaches them through their own getters.
 */
export const BACKS: Readonly<Partial<Record<DecisionSeam, GenerativeSeam>>> = {
  label_decision: "item_defaults",
  suggestion_decision: "item_suggestions",
  menu_match_decision: "menu_match",
  place_review_decision: "place_review",
  flavour_tag_decision: "flavour_tags",
  recipe_decision: "recipe_photo",
};

export type DecisionDeps = Parameters<DecisionBuilder<unknown>>[0];

/** A moved seam's builder and setter, with the implementation's type closed over. */
export type DecisionImpl = {
  /** Build and install; `false` (nothing installed) when the builder declines. */
  readonly tryInstall: (deps: DecisionDeps) => boolean;
};

const impl = <T>(
  build: DecisionBuilder<T>,
  install: (implementation: T) => void,
): DecisionImpl => ({
  tryInstall: (deps) => {
    const built = build(deps);
    if (built === null) return false;
    install(built);
    return true;
  },
});

/** Every moved generative seam (L5). */
export const DECISION_IMPLS: Readonly<
  Partial<Record<GenerativeSeam, DecisionImpl>>
> = {
  item_defaults: impl(itemDefaultsDecision, setItemDefaultsProvider),
  item_suggestions: impl(itemSuggestionsDecision, setItemSuggestionsProvider),
  menu_match: impl(menuMatchDecision, setMenuMatchVerifier),
  place_review: impl(placeReviewDecision, setPlaceReviewer),
  flavour_tags: impl(flavourTagsDecision, setFlavourTagSuggester),
  recipe_photo: impl(recipePhotoDecision, setRecipePhotoExtractor),
};

/**
 * Put a metered decider behind every decision seam — or, with no decider,
 * put every seam back to its `unconfigured` default, so a process never keeps
 * a decider from an earlier install. Returns the per-seam factory builders
 * receive, or `null` when there is no decider.
 */
export const installDeciders = (
  decider: Decider | null,
  budget?: ModelBudget,
): ((seam: DecisionSeam) => MeteredDecider) | null => {
  const metered =
    decider === null
      ? null
      : (seam: DecisionSeam): MeteredDecider => {
          const spec: DecisionSeamSpec = DECISION_SEAMS[seam];
          return meteredDeciderFor(decider, seam, {
            ...(budget === undefined ? {} : { budget }),
            ...(spec.entityType === undefined
              ? {}
              : { entityType: spec.entityType }),
          });
        };
  for (const seam of DECISION_SEAM_NAMES) {
    DECISION_SEAMS[seam].install(
      metered === null ? unconfiguredDecider(seam) : metered(seam),
    );
  }
  return metered;
};
