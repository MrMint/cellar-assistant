/**
 * The fixture decider (`./fixture-decider.ts`) and how `installAI` installs
 * it: key > fixture > none, the production refusal, each scripted seam,
 * abstention and list advance.
 */
import { readFileSync } from "node:fs";
import type { Ctx } from "@cellar-assistant/contracts";
import { afterEach, describe, expect, it } from "vitest";
import type { ModelReserveInput } from "../../actors/budget-actor.ts";
import { getDuplicateDecider, getPhotoDecider } from "../decisions.ts";
import type { ModelBudget } from "./budget.ts";
import { aiCapabilities, decisionCapabilities } from "./capabilities.ts";
import type {
  Decider,
  DecisionQuestion,
  DecisionRequest,
} from "./decider-types.ts";
import type { FixtureAnswers, ScriptedDecision } from "./fixture.ts";
import { FIXTURE_ANSWERS } from "./fixture.ts";
import {
  createFixtureDecider,
  FIXTURE_DECIDER_NAME,
} from "./fixture-decider.ts";
import { installAI } from "./install.ts";

const ctx: Ctx = {
  viewerId: "11111111-1111-4111-8111-111111111111",
  kind: "user",
  requestId: "r-fixture-decider",
};

const budget: ModelBudget & { reserved: ModelReserveInput[] } = {
  reserved: [],
  reserve: async (_c, input) => {
    budget.reserved.push(input);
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
};

const FIXTURE_ENV = { AI_PROVIDER: "fixture" } as const;

const realDecider: Decider = {
  name: "gemini-decisions",
  decide: async () => ({ answers: {}, inputTokens: 1, model: "real" }),
};

const choice = (
  options: Readonly<Record<string, string>>,
): DecisionQuestion => ({ type: "choice", instructions: "?", options });

const ROUTER: Readonly<Record<string, DecisionQuestion>> = {
  kind: choice({
    LABEL: "a label",
    MENU: "a menu",
    RECIPE: "a recipe",
    OTHER: "else",
  }),
  item_type: choice({ WINE: "wine", SPIRIT: "spirit", NONE: "none" }),
};

/** A duplicate check's options: candidate ids are minted, descriptions name them. */
const DUPLICATE: Readonly<Record<string, DecisionQuestion>> = {
  same: choice({
    c_1: "Los Arcos Blanco Tequila, Hacienda Los Arcos, spirit",
    c_2: "Los Arcos Reposado Tequila, Hacienda Los Arcos, spirit",
    NONE: "None of these is the same item.",
  }),
};

const SCORE: DecisionQuestion = {
  type: "score",
  instructions: "?",
  levels: ["0", "1", "2", "3", "4"],
};

const ask = (
  questions: Readonly<Record<string, DecisionQuestion>>,
): DecisionRequest => ({ input: [{ kind: "text", text: "x" }], questions });

const scenario = (name: string) => () => JSON.stringify({ scenario: name });

const pOf = (a: { type: string; value: unknown; probabilities?: unknown }) =>
  a.type === "choice"
    ? (a.probabilities as Record<string, number>)[a.value as string]
    : undefined;

afterEach(() => {
  installAI({ env: {} });
  budget.reserved.length = 0;
});

describe("installAI's decider precedence: key > fixture > none", () => {
  it("installs the real decider when the key is set, even on a fixture stack", () => {
    const result = installAI({
      env: { ...FIXTURE_ENV, GOOGLE_AI_API_KEY: "test-key" },
      decider: realDecider,
      budget,
    });
    expect(result.decider).toBe(true);
    expect(getPhotoDecider()(ctx).name).toBe("gemini-decisions");
  });

  it("installs the fixture decider on a fixture stack with no key", async () => {
    const result = installAI({ env: FIXTURE_ENV, budget });
    expect(result.decider).toBe(true);
    const photo = getPhotoDecider()(ctx);
    expect(photo.name).toBe(FIXTURE_DECIDER_NAME);
    // Metered like the real one: one reservation on the seam's meter.
    await photo.decide(ask(ROUTER));
    expect(budget.reserved.map((r) => r.seam)).toEqual(["photo_decision"]);
    expect(getDuplicateDecider()(ctx).name).toBe(FIXTURE_DECIDER_NAME);
  });

  it("turns the decision-only capabilities on in a fixture stack", () => {
    installAI({ env: FIXTURE_ENV, budget });
    const on = decisionCapabilities(true);
    expect(on.photoRouting).toBe(true);
    expect(on.flavourProfiles).toBe(true);
    expect(aiCapabilities()).toMatchObject(on);
  });

  it("installs none with no key and no fixture provider", async () => {
    expect(installAI({ env: {} }).decider).toBe(false);
    await expect(
      getPhotoDecider()(ctx).decide(ask(ROUTER)),
    ).rejects.toMatchObject({ reason: "AI_UNCONFIGURED" });
    expect(aiCapabilities().photoRouting).toBe(false);
  });

  it("never installs the fixture decider in production: the boot stops first", async () => {
    expect(() =>
      installAI({ env: { ...FIXTURE_ENV, NODE_ENV: "production" }, budget }),
    ).toThrow(/NODE_ENV=production/);
    await expect(
      getPhotoDecider()(ctx).decide(ask(ROUTER)),
    ).rejects.toMatchObject({ reason: "AI_UNCONFIGURED" });
    expect(budget.reserved).toEqual([]);
  });
});

describe("the scripted scenarios", () => {
  const route = async (name: string) => {
    const d = createFixtureDecider("photo_decision", {
      scenario: scenario(name),
    });
    return (await d.decide(ask(ROUTER))).answers;
  };

  it.each([
    ["route-label", "LABEL", "WINE"],
    ["route-menu", "MENU", "NONE"],
    ["route-recipe", "RECIPE", "NONE"],
    ["route-other", "OTHER", "NONE"],
  ])("%s routes to %s above the router's floor", async (name, kind, type) => {
    const answers = await route(name);
    expect(answers.kind).toMatchObject({ type: "choice", value: kind });
    expect(pOf(answers.kind as never)).toBeGreaterThanOrEqual(0.9);
    expect(answers.item_type).toMatchObject({ value: type });
  });

  it("is-this: one non-exact candidate at p >= 0.9", async () => {
    const d = createFixtureDecider("duplicate_decision", {
      scenario: scenario("is-this"),
    });
    const { same } = (await d.decide(ask(DUPLICATE))).answers;
    expect(same).toMatchObject({ type: "choice", value: "c_2" });
    expect(pOf(same as never)).toBeGreaterThanOrEqual(0.9);
  });

  it("which-one: several candidates, ordered, none sure", async () => {
    const d = createFixtureDecider("duplicate_decision", {
      scenario: scenario("which-one"),
    });
    const { same } = (await d.decide(ask(DUPLICATE))).answers;
    const p = (same as { probabilities: Record<string, number> }).probabilities;
    expect(same?.value).toBe("c_1");
    expect(p.c_1).toBeGreaterThan(p.c_2 ?? 1);
    expect(p.c_2).toBeGreaterThan(p.NONE ?? 1);
    expect(Math.max(...Object.values(p))).toBeLessThan(0.9);
    expect(Object.values(p).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });

  it("add-new: NONE is sure", async () => {
    const d = createFixtureDecider("duplicate_decision", {
      scenario: scenario("add-new"),
    });
    const { same } = (await d.decide(ask(DUPLICATE))).answers;
    expect(same).toMatchObject({ value: "NONE" });
  });

  it("names only candidates the full fixture's catalogue holds", () => {
    const stages = new URL("../../../scripts/fixtures/", import.meta.url);
    const catalogue =
      readFileSync(new URL("stages/drafts.ts", stages), "utf8") +
      readFileSync(new URL("corpus/labelled.ts", stages), "utf8");
    const refs = new Set<string>();
    for (const s of Object.values(FIXTURE_ANSWERS.scenarios)) {
      const entry = s.decisions?.duplicate_decision;
      for (const call of [entry ?? []].flat() as ScriptedDecision[]) {
        for (const a of Object.values(call)) {
          if (a.type !== "choice") continue;
          const named =
            "probabilities" in a ? Object.keys(a.probabilities) : [a.value];
          for (const n of named) refs.add(n);
        }
      }
    }
    refs.delete("NONE");
    expect(refs.size).toBeGreaterThan(0);
    for (const ref of refs) expect(catalogue).toContain(`"${ref}"`);
  });

  it("flavour-profile advances per call and restarts when the scenario is written again", async () => {
    let written = JSON.stringify({ scenario: "flavour-profile" });
    const d = createFixtureDecider("flavour_profile_decision", {
      scenario: () => written,
    });
    const questions = { body: SCORE, sweetness: SCORE, acidity: SCORE };
    const levels = async () =>
      Object.fromEntries(
        Object.entries((await d.decide(ask(questions))).answers).map(
          ([k, a]) => [k, a.value],
        ),
      );
    expect(await levels()).toEqual({ body: 4, sweetness: 3, acidity: 3 });
    expect(await levels()).toEqual({ body: 1, sweetness: 1, acidity: 1 });
    expect(await levels()).toEqual({ body: 2, sweetness: 0, acidity: 2 });
    expect(await levels()).toEqual({ body: 4, sweetness: 3, acidity: 3 });
    written = JSON.stringify({ scenario: "flavour-profile", at: 2 });
    expect(await levels()).toEqual({ body: 4, sweetness: 3, acidity: 3 });
  });

  it("queue: each call site walks the list once per photo, whatever the interleaving (FR-10)", async () => {
    // One label photo asks `photo_decision` twice: the router (kind +
    // item_type) and item defaults' type-first (item_type alone). A single
    // cursor shared by both gave photo 1's type-first photo 2's answer, and
    // how the reads interleaved decided the outcome, so two theme shots of
    // one step disagreed (FD-D3).
    let written = JSON.stringify({ scenario: "queue", at: 1 });
    const d = createFixtureDecider("photo_decision", {
      scenario: () => written,
    });
    const TYPE_FIRST = { item_type: ROUTER.item_type as DecisionQuestion };
    const type = async (questions: Record<string, DecisionQuestion>) =>
      (await d.decide(ask(questions))).answers.item_type?.value;
    const expected = ["WINE", "SPIRIT", "WINE", "NONE", "WINE", "WINE"];

    // Light: each photo's router then its type-first.
    const light: unknown[] = [];
    for (let i = 0; i < 6; i++) {
      const routed = await type(ROUTER);
      expect(await type(TYPE_FIRST)).toBe(routed);
      light.push(routed);
    }
    expect(light).toEqual(expected);

    // Dark: the scenario is written again, and the next photo's router runs
    // before this photo's type-first.
    written = JSON.stringify({ scenario: "queue", at: 2 });
    const routed: unknown[] = [];
    const typed: unknown[] = [];
    routed.push(await type(ROUTER));
    for (let i = 1; i < 6; i++) {
      routed.push(await type(ROUTER));
      typed.push(await type(TYPE_FIRST));
    }
    typed.push(await type(TYPE_FIRST));
    expect(routed).toEqual(expected);
    expect(typed).toEqual(expected);
  });

  it("other-vintage: a sure Norton read at a vintage the catalogue lacks (F-8, FR-1)", async () => {
    const s = FIXTURE_ANSWERS.scenarios["other-vintage"] as
      { label?: { name?: string; wine?: { vintage?: string } } } | undefined;
    expect(s?.label?.name).toBe("Norton Reserva Malbec");
    const vintage = Number(s?.label?.wine?.vintage?.slice(0, 4));
    const corpus = readFileSync(
      new URL("../../../scripts/fixtures/corpus/labelled.ts", import.meta.url),
      "utf8",
    );
    // The catalogue's Norton row: name, then the vintage it was read at.
    const held = /"Norton Reserva Malbec",[\s\S]*?\n\s*(\d{4}),\n/.exec(corpus);
    expect(held?.[1]).toBeDefined();
    expect(vintage).not.toBe(Number(held?.[1]));
    const d = createFixtureDecider("duplicate_decision", {
      scenario: scenario("other-vintage"),
    });
    const { same } = (
      await d.decide(
        ask({
          same: choice({
            c_1: "Norton Reserva Malbec, Bodega Norton, wine, 2006",
            NONE: "None of these is the same item.",
          }),
        }),
      )
    ).answers;
    expect(same?.value).toBe("c_1");
    expect(pOf(same as never)).toBeGreaterThanOrEqual(0.9);
  });

  it.each([
    ["haul", ["COFFEE", "SPIRIT", "WINE", "BEER"]],
    ["bar-haul", ["SPIRIT", "BEER", "BEER", "BEER"]],
    ["bar-two", ["SPIRIT", "WINE"]],
    ["home-haul", ["SPIRIT", "BEER", "WINE"]],
    ["sure-beer", ["BEER"]],
    ["sure-weizen", ["BEER"]],
  ])(
    "%s: photo after photo is a label of the next kind",
    async (name, kinds) => {
      const d = createFixtureDecider("photo_decision", {
        scenario: scenario(name),
      });
      const router = {
        ...ROUTER,
        item_type: choice({
          WINE: "",
          BEER: "",
          SPIRIT: "",
          COFFEE: "",
          NONE: "",
        }),
      };
      for (const kind of kinds) {
        const { answers } = await d.decide(ask(router));
        expect(answers.kind).toMatchObject({ value: "LABEL" });
        expect(answers.item_type).toMatchObject({ value: kind });
      }
    },
  );

  it("every scenario captureui shoots exists", () => {
    for (const name of [
      "route-label",
      "route-menu",
      "route-recipe",
      "route-other",
      "is-this",
      "which-one",
    ]) {
      expect(FIXTURE_ANSWERS.scenarios[name]?.decisions).toBeDefined();
    }
  });
});

describe("answers and abstention", () => {
  const answers: FixtureAnswers = {
    scenarios: {
      s: {
        decisions: {
          duplicate_decision: {
            yes: { type: "noul", p: 0.8 },
            score: { type: "score", value: 1, p: 0.6 },
            pick: { type: "choice", value: "$2", p: 0.9 },
            nowhere: { type: "choice", value: "Not offered", p: 0.99 },
            mismatch: { type: "noul", p: 0.99 },
          },
        },
      },
    },
    images: {},
    embeddings: {},
  };
  const d = (name: string | null) =>
    createFixtureDecider("duplicate_decision", {
      answers,
      scenario: () =>
        name === null ? null : JSON.stringify({ scenario: name }),
    });
  const noul: DecisionQuestion = {
    type: "noul",
    instructions: "?",
    whenTrue: "y",
    whenFalse: "n",
  };
  const pick = choice({ a: "first", b: "second", c: "third" });
  const questions = {
    yes: noul,
    score: { ...SCORE, levels: ["0", "1", "2"] },
    pick,
    nowhere: pick,
    mismatch: pick,
  };

  it("gives each scripted answer in the contract's shape", async () => {
    const got = (await d("s").decide(ask(questions))).answers;
    expect(got.yes).toEqual({
      type: "noul",
      value: true,
      probability: 0.8,
      confidence: 0.8,
    });
    expect(got.score).toMatchObject({
      type: "score",
      value: 1,
      confidence: 0.6,
    });
    const score = got.score;
    if (score?.type !== "score") throw new Error("not a score");
    expect(score.probabilities[0]).toBeCloseTo(0.2);
    expect(score.expected).toBeCloseTo(1);
    expect(got.pick).toMatchObject({ value: "b", confidence: 0.9 });
  });

  it("abstains on a reference no option holds, a type mismatch, and no scenario", async () => {
    const lowChoice = {
      type: "choice",
      value: "a",
      probabilities: { a: 1 / 3, b: 1 / 3, c: 1 / 3 },
      confidence: 1 / 3,
    };
    const scripted = (await d("s").decide(ask(questions))).answers;
    expect(scripted.nowhere).toEqual(lowChoice);
    expect(scripted.mismatch).toEqual(lowChoice);

    for (const name of [null, "missing"]) {
      const got = (await d(name).decide(ask(questions))).answers;
      expect(Object.keys(got)).toEqual(Object.keys(questions));
      expect(got.yes).toMatchObject({ type: "noul", value: false });
      expect((got.yes as { probability: number }).probability).toBeLessThan(
        0.5,
      );
      expect(got.score).toMatchObject({ type: "score", value: 0, expected: 1 });
      expect((got.score as { confidence: number }).confidence).toBeLessThan(
        0.5,
      );
      expect(got.pick).toEqual(lowChoice);
    }
  });
});
