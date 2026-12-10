/**
 * D.1 / L26 with a fake decider and a fake generative pass: which fields go
 * where, the floor, abstention, and that a failure fails the request.
 */
import {
  type Ctx,
  FIELD_CONFIDENCE_KEY,
  ITEM_ATTRIBUTE_KEY,
} from "@cellar-assistant/contracts";
import { describe, expect, it } from "vitest";
import {
  emptySuggestibleFields,
  type ItemSuggestionsProvider,
  type ItemSuggestionsRequest,
} from "../../item-suggestions.ts";
import type {
  DecisionAnswer,
  DecisionRequest,
  MeteredDecider,
} from "../decider-types.ts";
import type { ItemVocabulary } from "../vocabulary.ts";
import { NOT_DETERMINABLE } from "./item-defaults.ts";
import { decisionItemSuggestions } from "./item-suggestions.ts";

const ctx = { viewerId: "u1" } as unknown as Ctx;

const vocabulary = (countries = 3): ItemVocabulary => ({
  beer_style: ["LAGER", "STOUT", "INDIA_PALE_ALE"],
  coffee_cultivar: ["BOURBON", "TYPICA"],
  country: [
    "GERMANY",
    "BELGIUM",
    ...Array.from({ length: countries - 2 }, (_, i) => `C_${i}`),
  ],
  sake_category: ["JUNMAI", "GINJO"],
  sake_rice_variety: ["YAMADA_NISHIKI", "OMACHI"],
  sake_type: ["FUTSU", "TOKUBETSU"],
  spirit_type: ["WHISKY", "GIN"],
  tea_category: ["GREEN", "BLACK"],
  wine_style: ["RED", "WHITE"],
  wine_variety: ["MERLOT", "SYRAH"],
});

const choice = (value: string, p: number): DecisionAnswer => ({
  type: "choice",
  value,
  probabilities: { [value]: p },
  confidence: p,
});

const fake = (
  answers: Record<string, DecisionAnswer>,
  fail?: Error,
): { decider: MeteredDecider; requests: DecisionRequest[] } => {
  const requests: DecisionRequest[] = [];
  return {
    requests,
    decider: () => ({
      name: "gemini-decisions",
      decide: async (request) => {
        requests.push(request);
        if (fail !== undefined) throw fail;
        return { answers, inputTokens: 1, model: "fake-dec" };
      },
    }),
  };
};

const bagKey = ITEM_ATTRIBUTE_KEY.BEER;

const request = (
  known: Record<string, unknown> = { country: null, [bagKey]: {} },
): ItemSuggestionsRequest => ({
  itemType: "BEER",
  name: "Rothaus Hefe Weizen",
  brandName: "Rothaus",
  known,
  wanted: emptySuggestibleFields("BEER", known),
});

const run = (
  answers: Record<string, DecisionAnswer>,
  options: {
    generative?: ItemSuggestionsProvider | null;
    fail?: Error;
    countries?: number;
    known?: Record<string, unknown>;
  } = {},
) => {
  const d = fake(answers, options.fail);
  const generativeCalls: ItemSuggestionsRequest[] = [];
  const generative =
    options.generative === undefined
      ? null
      : options.generative === null
        ? null
        : ((async (c, r) => {
            generativeCalls.push(r);
            return (options.generative as ItemSuggestionsProvider)(c, r);
          }) satisfies ItemSuggestionsProvider);
  const provider = decisionItemSuggestions({
    suggestion: d.decider,
    generative,
    vocabulary: async () => vocabulary(options.countries),
  });
  return {
    result: provider(ctx, request(options.known)),
    requests: d.requests,
    generativeCalls,
  };
};

describe("decisionItemSuggestions", () => {
  it("asks one text-only choice per wanted closed field", async () => {
    const t = run({});
    await t.result;
    const sent = t.requests[0];
    expect(sent?.input).toEqual([
      { kind: "text", text: 'A beer: "Rothaus Hefe Weizen" by Rothaus.' },
    ]);
    expect(Object.keys(sent?.questions ?? {}).sort()).toEqual(
      ["c_country", "c_style"].sort(),
    );
    const q = sent?.questions.c_style;
    expect(q?.type === "choice" && Object.keys(q.options)).toEqual([
      "LAGER",
      "STOUT",
      "INDIA_PALE_ALE",
      NOT_DETERMINABLE,
    ]);
  });

  it("fills at p ≥ 0.5 with L7 words, and never below the floor", async () => {
    const { result } = run({
      c_country: choice("GERMANY", 0.92),
      c_style: choice("LAGER", 0.49),
    });
    const r = await result;
    expect(r.defaults.country).toBe("GERMANY");
    expect(r.defaults[bagKey]).toBeUndefined();
    expect(r.defaults[FIELD_CONFIDENCE_KEY]).toEqual({ country: "sure" });
    expect(r.abstained).toBe(false);
    expect(r.note).toBeNull();
    expect(r.model).toBe("fake-dec");
  });

  it("likely and check, inside the bag", async () => {
    const { result } = run({
      c_country: choice("GERMANY", 0.75),
      c_style: choice("STOUT", 0.55),
    });
    const r = await result;
    expect(r.defaults[bagKey]).toEqual({ style: "STOUT" });
    expect(r.defaults[FIELD_CONFIDENCE_KEY]).toEqual({
      country: "likely",
      style: "check",
    });
  });

  it("NOT_DETERMINABLE everywhere is an abstention", async () => {
    const { result } = run({
      c_country: choice(NOT_DETERMINABLE, 0.99),
      c_style: choice(NOT_DETERMINABLE, 0.99),
    });
    const r = await result;
    expect(r).toMatchObject({ abstained: true, defaults: {}, note: null });
  });

  it("only asks the wanted fields: a known one is not asked", async () => {
    const t = run(
      { c_style: choice("LAGER", 0.99) },
      { known: { country: "GERMANY", [bagKey]: {} } },
    );
    const r = await t.result;
    expect(Object.keys(t.requests[0]?.questions ?? {})).toEqual(["c_style"]);
    expect(r.defaults.country).toBeUndefined();
  });

  it("a field over 254 values goes to the generative pass, alone", async () => {
    const t = run(
      { c_style: choice("LAGER", 0.99) },
      {
        countries: 255,
        generative: async () => ({
          abstained: false,
          note: "a note",
          defaults: { country: "BELGIUM" },
          model: "flash-lite",
        }),
      },
    );
    const r = await t.result;
    expect(Object.keys(t.requests[0]?.questions ?? {})).toEqual(["c_style"]);
    expect(t.generativeCalls[0]?.wanted).toEqual([
      { field: "country", on: "input" },
    ]);
    expect(r.defaults).toEqual({
      country: "BELGIUM",
      [bagKey]: { style: "LAGER" },
      [FIELD_CONFIDENCE_KEY]: { style: "sure" },
    });
    expect(r.note).toBeNull();
  });

  it("with no generative provider, a field it would answer stays blank", async () => {
    const t = run({ c_style: choice("LAGER", 0.99) }, { countries: 255 });
    const r = await t.result;
    expect(r.defaults.country).toBeUndefined();
    expect(r.abstained).toBe(false);
  });

  it("a generative abstention adds nothing", async () => {
    const t = run(
      {},
      {
        countries: 255,
        generative: async () => ({
          abstained: true,
          note: null,
          defaults: { country: "BELGIUM" },
          model: "flash-lite",
        }),
      },
    );
    expect((await t.result).defaults.country).toBeUndefined();
  });

  it("a failed decision call fails the request (L5)", async () => {
    const t = run({}, { fail: new Error("decider down") });
    await expect(t.result).rejects.toThrow("decider down");
  });

  it("a failed generative call fails the request too", async () => {
    const t = run(
      { c_style: choice("LAGER", 0.99) },
      {
        countries: 255,
        generative: async () => {
          throw new Error("flash down");
        },
      },
    );
    await expect(t.result).rejects.toThrow("flash down");
  });

  it("keeps the input gate: a blank name asks nothing", async () => {
    const d = fake({});
    const provider = decisionItemSuggestions({
      suggestion: d.decider,
      generative: null,
      vocabulary: async () => vocabulary(),
    });
    await expect(
      provider(ctx, { ...request(), name: " " }),
    ).rejects.toMatchObject({ reason: "NOTHING_READ" });
    expect(d.requests).toHaveLength(0);
  });
});
