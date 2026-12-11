/**
 * D.2 with fake deciders and a fake generative read: every branch of the
 * merge, and every wrong write it must make impossible — a closed field
 * filled below its floor, a decision answer kept after a refusal, a partial
 * result after a failed decision call.
 */
import {
  type Ctx,
  FIELD_CONFIDENCE_KEY,
  ITEM_ATTRIBUTE_KEY,
  type ItemType,
  REFERENCE_KINDS,
  ValidationError,
} from "@cellar-assistant/contracts";
import { describe, expect, it } from "vitest";
import { onboardingRowToDto } from "../../../actors/item-onboarding-actor.ts";
import type {
  ItemDefaultsProvider,
  ItemDefaultsRequest,
  ItemDefaultsResult,
} from "../../item-defaults.ts";
import { selectReferenceRows } from "../../reference-rows.ts";
import { withTestDb } from "../../testing.ts";
import type {
  DecisionAnswer,
  DecisionRequest,
  DecisionResponse,
  MeteredDecider,
} from "../decider-types.ts";
import {
  allowedValues,
  CONSTRAINED_ITEM_ATTRIBUTES,
  type ItemVocabulary,
} from "../vocabulary.ts";
import {
  decisionItemDefaults,
  fieldConfidenceOf,
  itemDefaultsDecision,
  MAX_DECISION_VALUES,
  NOT_DETERMINABLE,
  questionKeyOf,
} from "./item-defaults.ts";

const ctx = { viewerId: "u1" } as unknown as Ctx;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);

const values = (n: number, prefix: string) =>
  Array.from({ length: n }, (_, i) => `${prefix}_${i}`);

/** A small vocabulary: every table two to four values, `country` sized at will. */
const vocabulary = (countries = 4): ItemVocabulary =>
  ({
    beer_style: ["LAGER", "STOUT", "INDIA_PALE_ALE"],
    coffee_cultivar: ["BOURBON", "TYPICA"],
    country: ["FRANCE", "ITALY", "SPAIN", ...values(countries - 3, "C")],
    sake_category: ["JUNMAI", "GINJO"],
    sake_rice_variety: ["YAMADA_NISHIKI", "OMACHI"],
    sake_type: ["FUTSU", "TOKUBETSU"],
    spirit_type: ["WHISKY", "GIN"],
    tea_category: ["GREEN", "BLACK"],
    wine_style: ["RED", "WHITE", "ROSE"],
    wine_variety: ["MERLOT", "SYRAH", "PINOT_NOIR"],
  }) satisfies ItemVocabulary;

const choice = (value: string, p: number): DecisionAnswer => ({
  type: "choice",
  value,
  probabilities: { [value]: p },
  confidence: p,
});

type Fake = {
  readonly decider: MeteredDecider;
  readonly requests: DecisionRequest[];
};

const fakeDecider = (
  answer: (request: DecisionRequest) => Record<string, DecisionAnswer>,
  fail?: Error,
): Fake => {
  const requests: DecisionRequest[] = [];
  return {
    requests,
    decider: () => ({
      name: "gemini-decisions",
      decide: async (request): Promise<DecisionResponse> => {
        requests.push(request);
        if (fail !== undefined) throw fail;
        return { answers: answer(request), inputTokens: 1, model: "fake-dec" };
      },
    }),
  };
};

const wineAttrs = CONSTRAINED_ITEM_ATTRIBUTES.WINE;
const bag = ITEM_ATTRIBUTE_KEY.WINE;
const wineFields = wineAttrs.filter((a) => a.on === "attributes");

/** The vote's answer: every closed field filled, plus free ones. */
const voted = (): ItemDefaultsResult => {
  const attrs: Record<string, unknown> = { region: "Bordeaux" };
  const confidences: Record<string, string> = { name: "sure", region: "sure" };
  for (const a of wineFields) {
    attrs[a.field] = allowedValues(a, vocabulary())[0];
    confidences[a.field] = "sure";
  }
  confidences.country = "sure";
  return {
    defaults: {
      name: "Château Test",
      country: "ITALY",
      [bag]: attrs,
      [FIELD_CONFIDENCE_KEY]: confidences,
    },
    raw: JSON.stringify({ name: "Château Test", labelItemType: null }),
    model: "flash-lite",
    confidence: 0.9,
    brandName: "Test",
    detectedItemType: null,
  };
};

const request = (itemType: ItemType = "WINE"): ItemDefaultsRequest => ({
  itemType,
  frontLabelImageId: "front",
  backLabelImageId: "back",
  barcode: null,
  barcodeType: null,
});

const build = (options: {
  type?: Record<string, DecisionAnswer>;
  typeFail?: Error;
  label?: (r: DecisionRequest) => Record<string, DecisionAnswer>;
  labelFail?: Error;
  read?: ItemDefaultsProvider;
  countries?: number;
}) => {
  const photo = fakeDecider(
    () => options.type ?? { item_type: choice("WINE", 0.99) },
    options.typeFail,
  );
  const label = fakeDecider(options.label ?? (() => ({})), options.labelFail);
  let reads = 0;
  const provider = decisionItemDefaults({
    photo: photo.decider,
    label: label.decider,
    read: () => async (c, r) => {
      reads++;
      return (options.read ?? (async () => voted()))(c, r);
    },
    loadImages: async (_ctx, ids) => ids.map(() => JPEG),
    vocabulary: async () => vocabulary(options.countries),
  });
  return { provider, photo, label, reads: () => reads };
};

describe("fieldConfidenceOf (L7)", () => {
  it("maps p to words, and below 0.5 to no value", () => {
    expect(fieldConfidenceOf(0.95)).toBe("sure");
    expect(fieldConfidenceOf(0.9)).toBe("sure");
    expect(fieldConfidenceOf(0.89)).toBe("likely");
    expect(fieldConfidenceOf(0.7)).toBe("likely");
    expect(fieldConfidenceOf(0.69)).toBe("check");
    expect(fieldConfidenceOf(0.5)).toBe("check");
    expect(fieldConfidenceOf(0.49)).toBeNull();
  });
});

describe("decisionItemDefaults: (a) type first", () => {
  it("returns another sure type at once, with no generative read or label call", async () => {
    const t = build({ type: { item_type: choice("BEER", 0.95) } });
    const result = await t.provider(ctx, request("WINE"));
    expect(result.defaults).toEqual({});
    expect(result.detectedItemType).toBe("BEER");
    expect(JSON.parse(result.raw)).toEqual({ labelItemType: "BEER" });
    expect(t.reads()).toBe(0);
    expect(t.label.requests).toHaveLength(0);
    // The type question sees the front label only, at low resolution.
    const input = t.photo.requests[0]?.input ?? [];
    expect(input).toHaveLength(1);
    expect(input[0]).toMatchObject({ kind: "image", resolution: "low" });
  });

  it("reads on when the other type is below 0.9", async () => {
    const t = build({ type: { item_type: choice("BEER", 0.89) } });
    const result = await t.provider(ctx, request("WINE"));
    expect(t.reads()).toBe(1);
    expect(result.detectedItemType).toBeNull();
  });

  it("NONE is not a type: reads on", async () => {
    const t = build({ type: { item_type: choice("NONE", 0.99) } });
    await t.provider(ctx, request("WINE"));
    expect(t.reads()).toBe(1);
  });

  it("a sure same type sets detectedItemType and raw's labelItemType (L20)", async () => {
    const t = build({});
    const result = await t.provider(ctx, request("WINE"));
    expect(result.detectedItemType).toBe("WINE");
    expect(JSON.parse(result.raw)).toMatchObject({
      name: "Château Test",
      labelItemType: "WINE",
    });
    const dto = onboardingRowToDto({
      id: "o1",
      userId: "u1",
      status: "COMPLETED",
      itemType: "wine",
      barcode: null,
      barcodeType: null,
      frontLabelImageId: "front",
      backLabelImageId: null,
      defaults: JSON.stringify(result.defaults),
      rawDefaults: result.raw,
      aiModel: result.model,
      confidence: result.confidence,
      lastReprocessResult: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      cellarId: null,
      confirmedFields: [],
      vintageAnswer: null,
      displayName: null,
    } as unknown as Parameters<typeof onboardingRowToDto>[0]);
    expect(dto.detectedItemType).toBe("WINE");
  });

  it("the early return's raw is surfaced by onboardingRowToDto too", async () => {
    const t = build({ type: { item_type: choice("SAKE", 0.97) } });
    const result = await t.provider(ctx, request("WINE"));
    const dto = onboardingRowToDto({
      id: "o1",
      userId: "u1",
      status: "COMPLETED",
      itemType: "wine",
      defaults: "{}",
      rawDefaults: result.raw,
      lastReprocessResult: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      vintageAnswer: null,
    } as unknown as Parameters<typeof onboardingRowToDto>[0]);
    expect(dto.detectedItemType).toBe("SAKE");
  });

  it("a failed type call fails the read (L5)", async () => {
    const t = build({ typeFail: new Error("decider down") });
    await expect(t.provider(ctx, request())).rejects.toThrow("decider down");
    expect(t.reads()).toBe(0);
  });
});

describe("decisionItemDefaults: F-6, the router's answer reused (FR-3)", () => {
  it("a routed sure type is not asked again: one photo_decision per photo", async () => {
    const t = build({});
    const result = await t.provider(ctx, {
      ...request("WINE"),
      routedItemType: "WINE",
    });
    expect(t.photo.requests).toHaveLength(0);
    expect(t.reads()).toBe(1);
    expect(result.detectedItemType).toBe("WINE");
    expect(JSON.parse(result.raw)).toMatchObject({ labelItemType: "WINE" });
  });

  it("a routed other type returns at once, as an asked one does", async () => {
    const t = build({});
    const result = await t.provider(ctx, {
      ...request("WINE"),
      routedItemType: "BEER",
    });
    expect(t.photo.requests).toHaveLength(0);
    expect(t.reads()).toBe(0);
    expect(result.defaults).toEqual({});
    expect(result.detectedItemType).toBe("BEER");
  });

  it("a router that was not sure (null) is not asked again either", async () => {
    const t = build({});
    const result = await t.provider(ctx, {
      ...request("WINE"),
      routedItemType: null,
    });
    expect(t.photo.requests).toHaveLength(0);
    expect(t.reads()).toBe(1);
    expect(result.detectedItemType).toBeNull();
  });

  it("with no router answer the read asks, once", async () => {
    const t = build({});
    await t.provider(ctx, request("WINE"));
    expect(t.photo.requests).toHaveLength(1);
  });
});

describe("decisionItemDefaults: (b, c) the merge", () => {
  it("asks one choice per closed field over its values plus NOT_DETERMINABLE, both labels at medium", async () => {
    const t = build({});
    await t.provider(ctx, request());
    const sent = t.label.requests[0];
    expect(Object.keys(sent?.questions ?? {}).sort()).toEqual(
      wineAttrs.map((a) => questionKeyOf(a.field)).sort(),
    );
    for (const a of wineAttrs) {
      const q = sent?.questions[questionKeyOf(a.field)];
      expect(q?.type).toBe("choice");
      if (q?.type !== "choice") continue;
      expect(Object.keys(q.options)).toEqual([
        ...allowedValues(a, vocabulary()),
        NOT_DETERMINABLE,
      ]);
    }
    const images = sent?.input.filter((b) => b.kind === "image") ?? [];
    expect(images).toHaveLength(2);
    for (const image of images)
      expect(image).toMatchObject({ resolution: "medium" });
  });

  it("closed fields take the decider's value at p ≥ 0.5 with L7 words; free fields keep the vote", async () => {
    const [first, second] = wineFields;
    if (first === undefined) throw new Error("wine has no closed attribute");
    const t = build({
      label: () => ({
        c_country: choice("FRANCE", 0.95),
        [questionKeyOf(first.field)]: choice(
          allowedValues(first, vocabulary())[1] ?? "",
          0.75,
        ),
        ...(second === undefined
          ? {}
          : {
              [questionKeyOf(second.field)]: choice(
                allowedValues(second, vocabulary())[2] ?? "",
                0.55,
              ),
            }),
      }),
    });
    const result = await t.provider(ctx, request());
    expect(result.defaults.country).toBe("FRANCE");
    expect(result.defaults.name).toBe("Château Test");
    const attrs = result.defaults[bag] as Record<string, unknown>;
    expect(attrs.region).toBe("Bordeaux");
    expect(attrs[first.field]).toBe(allowedValues(first, vocabulary())[1]);
    const confidences = result.defaults[FIELD_CONFIDENCE_KEY] as Record<
      string,
      string
    >;
    expect(confidences.country).toBe("sure");
    expect(confidences[first.field]).toBe("likely");
    expect(confidences.name).toBe("sure");
    expect(confidences.region).toBe("sure");
    if (second !== undefined) {
      expect(attrs[second.field]).toBe(allowedValues(second, vocabulary())[2]);
      expect(confidences[second.field]).toBe("check");
    }
  });

  it("never fills a closed field below the 0.5 floor, nor keeps the vote's value there", async () => {
    const t = build({ label: () => ({ c_country: choice("FRANCE", 0.49) }) });
    const result = await t.provider(ctx, request());
    expect(result.defaults.country).toBeUndefined();
    const confidences = result.defaults[FIELD_CONFIDENCE_KEY] as Record<
      string,
      string
    >;
    expect(confidences.country).toBeUndefined();
  });

  it("leaves a field blank on NOT_DETERMINABLE, whatever the vote read", async () => {
    const t = build({
      label: () => ({ c_country: choice(NOT_DETERMINABLE, 0.99) }),
    });
    const result = await t.provider(ctx, request());
    expect(result.defaults.country).toBeUndefined();
    const attrs = result.defaults[bag] as Record<string, unknown>;
    for (const a of wineFields) expect(attrs[a.field]).toBeUndefined();
  });

  it("an illegible label stands: the decision answers are thrown away (L8)", async () => {
    const t = build({
      label: () => ({ c_country: choice("FRANCE", 0.99) }),
      read: async () => {
        throw new ValidationError("no wine label", "NOTHING_READ");
      },
    });
    await expect(t.provider(ctx, request())).rejects.toMatchObject({
      reason: "NOTHING_READ",
    });
  });

  it("a refusal stands even when the decision call also failed", async () => {
    const t = build({
      labelFail: new Error("decider down"),
      read: async () => {
        throw new ValidationError("a menu", "LOOKS_LIKE_MENU");
      },
    });
    await expect(t.provider(ctx, request())).rejects.toMatchObject({
      reason: "LOOKS_LIKE_MENU",
    });
  });

  it("(e) a failed decision call fails the whole read: no partial result", async () => {
    const t = build({ labelFail: new Error("decider down") });
    await expect(t.provider(ctx, request())).rejects.toThrow("decider down");
  });

  it("a vote that found another kind, with the type decider unsure, stays F-77", async () => {
    const other: ItemDefaultsResult = {
      defaults: {},
      raw: "{}",
      model: "m",
      confidence: 0,
      detectedItemType: "BEER",
    };
    const t = build({
      type: { item_type: choice("WINE", 0.6) },
      label: () => ({ c_country: choice("FRANCE", 0.99) }),
      read: async () => other,
    });
    expect(await t.provider(ctx, request())).toEqual(other);
  });
});

describe("decisionItemDefaults: (d) a vocabulary over 254 values", () => {
  it("stays on the vote, and is not asked", async () => {
    const t = build({ countries: MAX_DECISION_VALUES + 1 });
    const result = await t.provider(ctx, request());
    expect(t.label.requests[0]?.questions.c_country).toBeUndefined();
    expect(result.defaults.country).toBe("ITALY");
    const confidences = result.defaults[FIELD_CONFIDENCE_KEY] as Record<
      string,
      string
    >;
    expect(confidences.country).toBe("sure");
  });

  it("254 values is still one question", async () => {
    const t = build({ countries: MAX_DECISION_VALUES });
    await t.provider(ctx, request());
    const q = t.label.requests[0]?.questions.c_country;
    expect(q?.type === "choice" && Object.keys(q.options).length).toBe(255);
  });

  it("every type's real vocabulary sizes against the 254 line (L44)", async () => {
    // `itemVocabulary()`'s tables, read from the test database the way
    // `databaseVocabularyLoader` reads them.
    const real = await withTestDb(async (db) => {
      const out: Record<string, readonly string[]> = {};
      for (const kind of REFERENCE_KINDS) {
        out[kind] = (await selectReferenceRows(db, kind)).map((r) => r.value);
      }
      return out as ItemVocabulary;
    });
    const sizes: Record<string, number> = {};
    for (const [type, attributes] of Object.entries(
      CONSTRAINED_ITEM_ATTRIBUTES,
    )) {
      for (const a of attributes) {
        const n = allowedValues(a, real).length;
        expect(n, `${type}.${a.field} is empty`).toBeGreaterThan(0);
        sizes[`${type}.${a.field}`] = n;
      }
    }
    // Every field fits one question today; one that grows past the line
    // moves to the vote by itself, and this snapshot says so.
    const over = Object.entries(sizes).filter(
      ([, n]) => n > MAX_DECISION_VALUES,
    );
    expect(over).toEqual([]);
  });
});

describe("itemDefaultsDecision", () => {
  it("needs the generative read: null without it (L18)", () => {
    const deps = {
      decider: () => fakeDecider(() => ({})).decider,
      generative: null,
      loadImages: async () => [],
    };
    expect(itemDefaultsDecision(deps)).toBeNull();
  });

  it("builds with it", () => {
    const deps = {
      decider: () => fakeDecider(() => ({})).decider,
      generative: (() => {
        throw new Error("not called");
      }) as never,
      loadImages: async () => [],
    };
    expect(typeof itemDefaultsDecision(deps)).toBe("function");
  });
});
