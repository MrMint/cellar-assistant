/**
 * E.4: the decision-backed recipe extraction, against a fake decider and a
 * fake generative extraction.
 *
 *   bun run --bun vitest run src/lib/ai/decision/recipe-photo.test.ts
 */
import type { Ctx, ExtractedRecipe } from "@cellar-assistant/contracts";
import { ValidationError } from "@cellar-assistant/contracts";
import { describe, expect, it } from "vitest";
import type {
  RecipePhotoExtractionRequest,
  RecipePhotoExtractor,
} from "../../recipe-photo-ai.ts";
import type {
  Decider,
  DecisionAnswer,
  DecisionRequest,
} from "../decider-types.ts";
import {
  decisionRecipePhoto,
  mergeRecipeClosedFields,
  RECIPE_FIELD_FLOOR,
  recipePhotoDecision,
} from "./recipe-photo.ts";

const ctx: Ctx = {
  viewerId: "11111111-1111-4111-8111-111111111111",
  kind: "user",
  requestId: "r-1",
};

/** The eight bytes a PNG starts with: enough for `requireImageMime`. */
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const choice = (value: string, p: number): DecisionAnswer => ({
  type: "choice",
  value,
  probabilities: { [value]: p },
  confidence: p,
});

const EXTRACTED: ExtractedRecipe = {
  name: "Old Fashioned",
  type: "cocktail",
  description: "Stirred.",
  ingredients: [
    {
      name: "bourbon",
      quantityText: "2 oz",
      baseSpirit: "bourbon",
      role: "base",
    },
    { name: "demerara syrup", baseSpirit: null, role: "sweetener" },
    { name: "Angostura bitters", baseSpirit: null, role: null },
  ],
  instructions: [{ instructionText: "Stir with ice." }],
  groupName: null,
  groupCategory: null,
  confidence: 0.8,
};

const PHOTO: RecipePhotoExtractionRequest = {
  jobId: "job-1",
  fileId: "file-1",
  additionalFileIds: ["file-2"],
  notes: null,
};

const harness = (
  answers: Readonly<Record<string, DecisionAnswer>>,
  extraction: ExtractedRecipe | Error = EXTRACTED,
) => {
  const requests: DecisionRequest[] = [];
  const loads: (readonly string[])[] = [];
  const extractedWith: (readonly Uint8Array[])[] = [];
  const decider: Decider = {
    name: "gemini-decisions",
    decide: async (request) => {
      requests.push(request);
      return { answers, inputTokens: 10, model: "gemini-decision-1" };
    },
  };
  const extract =
    (images: readonly Uint8Array[]): RecipePhotoExtractor =>
    async () => {
      extractedWith.push(images);
      if (extraction instanceof Error) throw extraction;
      return { recipe: extraction, model: "gemini-3.5-flash" };
    };
  const run = decisionRecipePhoto({
    decider: () => decider,
    extract,
    loadImages: async (_c, ids) => {
      loads.push(ids);
      return ids.map(() => PNG);
    },
  });
  return { requests, loads, extractedWith, run };
};

describe("mergeRecipeClosedFields", () => {
  it("fills the category the extraction left out (P10's whole gain)", () => {
    const merged = mergeRecipeClosedFields(EXTRACTED, {
      category: choice("cocktail", 0.97),
    });
    expect(merged.groupCategory).toBe("cocktail");
    expect(merged).toEqual({ ...EXTRACTED, groupCategory: "cocktail" });
  });

  it("replaces type, category, spirit and role at p ≥ 0.5", () => {
    const merged = mergeRecipeClosedFields(EXTRACTED, {
      recipe_type: choice("food", 0.5),
      category: choice("other", 0.9),
      spirit_0: choice("rye", 0.8),
      role_2: choice("bitters", 0.99),
    });
    expect(RECIPE_FIELD_FLOOR).toBe(0.5);
    expect(merged.type).toBe("food");
    expect(merged.groupCategory).toBe("other");
    expect(merged.ingredients[0]?.baseSpirit).toBe("rye");
    expect(merged.ingredients[2]?.role).toBe("bitters");
    // Untouched lines and free fields are the extraction's.
    expect(merged.ingredients[1]).toEqual(EXTRACTED.ingredients[1]);
    expect(merged.name).toBe(EXTRACTED.name);
    expect(merged.instructions).toBe(EXTRACTED.instructions);
  });

  it("never replaces a closed field below 0.5", () => {
    const merged = mergeRecipeClosedFields(
      { ...EXTRACTED, groupCategory: "punch" },
      {
        recipe_type: choice("food", 0.49),
        category: choice("shot", 0.49),
        spirit_0: choice("none", 0.49),
        role_0: choice("garnish", 0.3),
      },
    );
    expect(merged).toEqual({ ...EXTRACTED, groupCategory: "punch" });
  });

  it("a confident 'none' clears a line's spirit", () => {
    const merged = mergeRecipeClosedFields(EXTRACTED, {
      spirit_0: choice("none", 0.9),
    });
    expect(merged.ingredients[0]?.baseSpirit).toBeNull();
  });

  it("never writes a value outside the field's vocabulary", () => {
    const merged = mergeRecipeClosedFields(EXTRACTED, {
      recipe_type: choice("dessert", 0.99),
      category: choice("smoothie", 0.99),
      spirit_0: choice("cola", 0.99),
      role_1: choice("garnish_and_more", 0.99),
      // A key with no line behind it changes nothing.
      role_7: choice("acid", 0.99),
    });
    expect(merged).toEqual(EXTRACTED);
  });
});

describe("decisionRecipePhoto", () => {
  it("loads the photos once, extracts, then asks on the extraction's own lines", async () => {
    const { requests, loads, extractedWith, run } = harness({
      category: choice("cocktail", 0.95),
    });
    const result = await run(ctx, PHOTO);
    expect(loads).toEqual([["file-1", "file-2"]]);
    expect(extractedWith).toEqual([[PNG, PNG]]);
    const [request] = requests;
    expect(request?.input).toEqual([
      {
        kind: "image",
        bytes: PNG,
        mimeType: "image/png",
        resolution: "medium",
      },
      {
        kind: "image",
        bytes: PNG,
        mimeType: "image/png",
        resolution: "medium",
      },
    ]);
    expect(Object.keys(request?.questions ?? {})).toEqual([
      "recipe_type",
      "category",
      "spirit_0",
      "role_0",
      "spirit_1",
      "role_1",
      "spirit_2",
      "role_2",
    ]);
    const spirit = request?.questions.spirit_1;
    expect(spirit?.type === "choice" && spirit.instructions).toContain(
      '"demerara syrup"',
    );
    expect(result).toEqual({
      recipe: { ...EXTRACTED, groupCategory: "cocktail" },
      model: "gemini-3.5-flash",
    });
  });

  it("pasted text: no image is loaded, and the decision reads the text", async () => {
    const { requests, loads, run } = harness({});
    await run(ctx, {
      ...PHOTO,
      fileId: null,
      additionalFileIds: [],
      text: "2 oz bourbon…",
    });
    expect(loads).toEqual([]);
    expect(requests[0]?.input).toEqual([
      { kind: "text", text: "2 oz bourbon…" },
    ]);
  });

  it("a refusal from the extraction stands, and no decision is asked", async () => {
    const refusal = new ValidationError("no recipe", "NOTHING_READ");
    const { requests, run } = harness({}, refusal);
    await expect(run(ctx, PHOTO)).rejects.toBe(refusal);
    expect(requests).toHaveLength(0);
  });

  it("a failed decision call fails the extraction (L5)", async () => {
    const run = decisionRecipePhoto({
      decider: () => ({
        name: "gemini-decisions",
        decide: async () => {
          throw new Error("402 billing");
        },
      }),
      extract: () => async () => ({ recipe: EXTRACTED, model: "m" }),
      loadImages: async (_c, ids) => ids.map(() => PNG),
    });
    await expect(run(ctx, PHOTO)).rejects.toThrow("402 billing");
  });
});

describe("recipePhotoDecision", () => {
  const decider: Decider = {
    name: "gemini-decisions",
    decide: async () => ({ answers: {}, inputTokens: 0, model: "m" }),
  };

  it("declines without a generative provider (L18)", () => {
    expect(
      recipePhotoDecision({
        decider: () => () => decider,
        generative: null,
        loadImages: async () => [],
      }),
    ).toBeNull();
  });

  it("builds on recipe_decision with one", () => {
    const seams: string[] = [];
    const built = recipePhotoDecision({
      decider: (seam) => {
        seams.push(seam);
        return () => decider;
      },
      generative: () => {
        throw new Error("not called while building");
      },
      loadImages: async () => [],
    });
    expect(typeof built).toBe("function");
    expect(seams).toEqual(["recipe_decision"]);
  });
});
