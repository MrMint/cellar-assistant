/**
 * The decision-backed `recipe_photo` seam (decisions build, part E.4), asking
 * `recipe_decision`.
 *
 * A wrapper, like D.2: today's generative extraction runs unchanged (L16), and
 * then one decision call answers the closed fields on the same photo or text —
 * the recipe's `type`, its `groupCategory`, and each extracted ingredient
 * line's `baseSpirit` and `role`. A decided value replaces the extraction's at
 * p ≥ {@link RECIPE_FIELD_FLOOR}; below it the extraction's value stands.
 *
 * Measured (P10, `src/eval/models/README.md`): all closed fields 92.2% → 99.1%.
 * The gain is the category, which the extraction fills only beside a
 * `groupName` (3.3% → 100%); type, spirits and roles together gain +0.3.
 *
 * The decision depends on the extraction's ingredient lines, so the two calls
 * run in sequence. A refusal from the extraction (`NOTHING_READ`) stands and no
 * decision is asked. With the key set, a failed decision call fails the
 * extraction: no partial result and no generative fallback (L5); nothing here
 * swallows an error (L42).
 */
import {
  BASE_SPIRIT_KINDS,
  type ExtractedRecipe,
  type ExtractedRecipeIngredient,
  INGREDIENT_ROLES,
  RECIPE_CATEGORIES,
  RECIPE_TYPES,
} from "@cellar-assistant/contracts";
import type {
  RecipePhotoExtractionRequest,
  RecipePhotoExtractor,
} from "../../recipe-photo-ai.ts";
import type {
  DecisionAnswer,
  DecisionBlock,
  DecisionBuilder,
  DecisionQuestion,
  MeteredDecider,
} from "../decider-types.ts";
import { GEMINI_IMAGE_MIMES, requireImageMime } from "../image-mime.ts";
import { type ImageLoader, presentIds } from "../images.ts";
import { providerRecipePhotoExtractor } from "../seams.ts";

/** A closed field is replaced only at p ≥ 0.5 (L7). */
export const RECIPE_FIELD_FLOOR = 0.5;

/** The spirit question's option for "this line is not a spirit". */
export const NOT_A_SPIRIT = "none";

const ROLE_HELP: Readonly<Record<string, string>> = {
  base: "the main spirit the drink is built on",
  modifier: "a liqueur, vermouth or fortified wine that shapes the base",
  sweetener: "a syrup, sugar or honey",
  acid: "citrus juice or another sour",
  bitters: "bitters, by the dash",
  mixer: "a lengthener: soda, tonic, juice, wine to top",
  garnish: "a garnish",
  other: "anything else (an egg white, cream, a food ingredient)",
};

/** The questions P10 measured, on the extraction's own ingredient lines. */
export const recipeQuestions = (
  lines: readonly string[],
): Record<string, DecisionQuestion> => {
  const questions: Record<string, DecisionQuestion> = {
    recipe_type: {
      type: "choice",
      instructions:
        "What does this recipe make? cocktail: a drink you mix and pour. " +
        "food: something you cook, bake or eat.",
      options: { cocktail: "A drink.", food: "Food." },
    },
    category: {
      type: "choice",
      instructions:
        "If it makes a drink, which kind? other if it is food or none fits.",
      options: {
        cocktail: "A mixed drink with alcohol, for one or two.",
        mocktail: "A mixed drink with no alcohol.",
        punch: "A large batch for a crowd, served from a bowl or pitcher.",
        shot: "A small drink served in a shot glass and drunk in one go.",
        other: "Food, or a drink that is none of these.",
      },
    },
  };
  lines.forEach((line, i) => {
    questions[`spirit_${i}`] = {
      type: "choice",
      instructions:
        `Ingredient line ${i + 1}: "${line}". If this line is a spirit, ` +
        "which one? none if it is not a spirit (a liqueur, vermouth, wine, " +
        "beer, juice, syrup, food).",
      options: {
        ...Object.fromEntries(
          BASE_SPIRIT_KINDS.map((k) => [k, k.replace(/_/g, " ")]),
        ),
        [NOT_A_SPIRIT]: "Not a spirit.",
      },
    };
    questions[`role_${i}`] = {
      type: "choice",
      instructions: `Ingredient line ${i + 1}: "${line}". What role does it play in the recipe?`,
      options: Object.fromEntries(
        INGREDIENT_ROLES.map((k) => [k, ROLE_HELP[k] ?? k]),
      ),
    };
  });
  return questions;
};

/**
 * The decided value of a `choice`, when it clears the floor and is one of
 * `allowed`; otherwise `undefined`, which means "keep the extraction's".
 */
const decided = (
  answer: DecisionAnswer | undefined,
  allowed: readonly string[],
): string | undefined => {
  if (answer?.type !== "choice") return undefined;
  const p = answer.probabilities[answer.value] ?? 0;
  if (!(p >= RECIPE_FIELD_FLOOR)) return undefined;
  return allowed.includes(answer.value) ? answer.value : undefined;
};

const SPIRIT_ANSWERS: readonly string[] = [...BASE_SPIRIT_KINDS, NOT_A_SPIRIT];

/**
 * The extraction with each closed field the decider answered at p ≥ 0.5
 * replaced. Free fields, and every field below the floor, are the
 * extraction's, untouched.
 */
export const mergeRecipeClosedFields = (
  recipe: ExtractedRecipe,
  answers: Readonly<Record<string, DecisionAnswer>>,
): ExtractedRecipe => {
  const type = decided(answers.recipe_type, RECIPE_TYPES);
  const category = decided(answers.category, RECIPE_CATEGORIES);
  const ingredients = recipe.ingredients.map(
    (line, i): ExtractedRecipeIngredient => {
      const spirit = decided(answers[`spirit_${i}`], SPIRIT_ANSWERS);
      const role = decided(answers[`role_${i}`], INGREDIENT_ROLES);
      return {
        ...line,
        ...(spirit === undefined
          ? {}
          : { baseSpirit: spirit === NOT_A_SPIRIT ? null : spirit }),
        ...(role === undefined ? {} : { role }),
      };
    },
  );
  return {
    ...recipe,
    ...(type === undefined ? {} : { type }),
    ...(category === undefined ? {} : { groupCategory: category }),
    ingredients,
  };
};

/* -------------------------------------------------------------------------- */
/* The implementation                                                          */
/* -------------------------------------------------------------------------- */

export type DecisionRecipePhotoDeps = {
  /** `recipe_decision`. */
  readonly decider: MeteredDecider;
  /** Today's generative extraction, given the images this call already loaded. */
  readonly extract: (images: readonly Uint8Array[]) => RecipePhotoExtractor;
  readonly loadImages: ImageLoader;
};

const photoIds = (request: RecipePhotoExtractionRequest): string[] =>
  request.fileId === null
    ? []
    : presentIds(request.fileId, ...request.additionalFileIds);

export const decisionRecipePhoto =
  (deps: DecisionRecipePhotoDeps): RecipePhotoExtractor =>
  async (ctx, request) => {
    const ids = photoIds(request);
    const images = ids.length === 0 ? [] : await deps.loadImages(ctx, ids);

    // The extraction first: its refusals stand, and its lines are what the
    // per-line questions ask about.
    const extraction = await deps.extract(images)(ctx, request);

    const input: DecisionBlock[] =
      request.fileId === null
        ? [{ kind: "text", text: request.text ?? "" }]
        : images.map((bytes, i) => ({
            kind: "image",
            bytes,
            mimeType: requireImageMime(
              bytes,
              GEMINI_IMAGE_MIMES,
              `recipe_decision image ${i}`,
            ),
            resolution: "medium",
          }));
    const response = await deps.decider(ctx).decide({
      input,
      questions: recipeQuestions(
        extraction.recipe.ingredients.map((line) => line.name),
      ),
    });
    return {
      ...extraction,
      recipe: mergeRecipeClosedFields(extraction.recipe, response.answers),
    };
  };

/**
 * Needs the generative provider: the extraction is still the generative read
 * (L16), so without it this returns `null` and the seam stays unconfigured
 * (L18).
 */
export const recipePhotoDecision: DecisionBuilder<RecipePhotoExtractor> = ({
  decider,
  generative,
  loadImages,
}) =>
  generative === null
    ? null
    : decisionRecipePhoto({
        decider: decider("recipe_decision"),
        extract: (images) =>
          providerRecipePhotoExtractor(generative, async () => [...images]),
        loadImages,
      });
