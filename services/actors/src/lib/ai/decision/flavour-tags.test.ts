/**
 * E.3: the decision-backed flavour tags, against a fake decider.
 *
 *   bun run --bun vitest run src/lib/ai/decision/flavour-tags.test.ts
 */
import type { Ctx, ItemType } from "@cellar-assistant/contracts";
import { MAX_FLAVOUR_SUGGESTIONS } from "@cellar-assistant/contracts";
import { describe, expect, it } from "vitest";
import type {
  Decider,
  DecisionAnswer,
  DecisionRequest,
} from "../decider-types.ts";
import {
  decisionFlavourTags,
  FLAVOUR_TAG_FLOOR,
  flavourEvidence,
  flavourTagsDecision,
  flavourTagsFor,
  mostSpecific,
} from "./flavour-tags.ts";

const ctx: Ctx = {
  viewerId: "11111111-1111-4111-8111-111111111111",
  kind: "user",
  requestId: "r-1",
};

const noul = (probability: number): DecisionAnswer => ({
  type: "noul",
  value: probability >= 0.5,
  probability,
  confidence: Math.abs(probability - 0.5) * 2,
});

/** A decider answering `p` for each listed key and 0.02 for the rest it was asked. */
const fakeDecider = (
  p: Readonly<Record<string, number>>,
  extra: Readonly<Record<string, DecisionAnswer>> = {},
) => {
  const requests: DecisionRequest[] = [];
  const decider: Decider = {
    name: "gemini-decisions",
    decide: async (request) => {
      requests.push(request);
      const answers: Record<string, DecisionAnswer> = { ...extra };
      for (const key of Object.keys(request.questions)) {
        answers[key] = noul(p[key] ?? 0.02);
      }
      return { answers, inputTokens: 100, model: "gemini-decision-1" };
    },
  };
  return { requests, suggest: decisionFlavourTags(() => decider) };
};

const ask = (
  suggest: ReturnType<typeof fakeDecider>["suggest"],
  note: string,
  itemType: ItemType = "WINE",
  existing: readonly string[] = [],
) => suggest(ctx, { note, itemType, existing });

describe("mostSpecific", () => {
  it.each([
    [["chocolate", "milk chocolate"], ["milk chocolate"]],
    [["apple", "green apple"], ["green apple"]],
    [["orange", "orange blossom"], ["orange blossom"]],
  ])("the README's parent/child pair %j keeps the child", (tags, kept) => {
    expect(mostSpecific(tags)).toEqual(kept);
  });

  it("keeps unrelated tags, and their order", () => {
    expect(mostSpecific(["cherry", "oak", "vanilla"])).toEqual([
      "cherry",
      "oak",
      "vanilla",
    ]);
  });

  it("drops a parent wherever it sits, and keeps a tag sharing only some words", () => {
    expect(
      mostSpecific(["orange", "cherry", "orange blossom", "orange peel"]),
    ).toEqual(["cherry", "orange blossom", "orange peel"]);
  });
});

describe("flavourEvidence (L27)", () => {
  it("is the note's own words for the tag, as written", () => {
    expect(flavourEvidence("Loads of Cherries and some oak", "cherry")).toBe(
      "Cherries",
    );
    expect(flavourEvidence("big milk-chocolate finish", "milk chocolate")).toBe(
      "milk chocolate",
    );
    expect(flavourEvidence("pretty oaky", "oak")).toBe("oaky");
  });

  it("is empty when the note says it in other words", () => {
    expect(flavourEvidence("tastes like a Black Forest gateau", "cherry")).toBe(
      "",
    );
    // Every word of the tag must be found, not just one.
    expect(flavourEvidence("chocolate all the way", "milk chocolate")).toBe("");
  });
});

describe("decisionFlavourTags", () => {
  it("asks one noul per tag in the item type's mask, with the note as input", async () => {
    const { requests, suggest } = fakeDecider({});
    await ask(suggest, "lots of cherry and oak", "TEA");
    const [request] = requests;
    const keys = Object.keys(request?.questions ?? {});
    expect(keys).toEqual(flavourTagsFor("TEA").map((t) => `t_${t.id}`));
    for (const key of keys) expect(key).toMatch(/^[a-z][a-z0-9_]*$/);
    expect(
      Object.values(request?.questions ?? {}).every((q) => q.type === "noul"),
    ).toBe(true);
    expect(request?.input).toEqual([
      {
        kind: "text",
        text: 'A tea drinker\'s note:\n"""\nlots of cherry and oak\n"""',
      },
    ]);
  });

  it("returns the tags at p ≥ 0.5, most probable first, with their evidence", async () => {
    const { suggest } = fakeDecider({
      t_cherry: 0.7,
      t_oak: 0.95,
      t_vanilla: 0.49,
    });
    expect(
      await ask(suggest, "Cherries up front, oaky finish, hint of vanilla"),
    ).toEqual({
      abstained: false,
      tags: [
        { tag: "oak", evidence: "oaky" },
        { tag: "cherry", evidence: "Cherries" },
      ],
    });
    expect(FLAVOUR_TAG_FLOOR).toBe(0.5);
  });

  it("drops a parent picked beside its child (P5's every false positive)", async () => {
    const { suggest } = fakeDecider({
      t_chocolate: 0.8,
      t_milk_chocolate: 0.9,
    });
    const result = await ask(suggest, "creamy milk chocolate", "BEER");
    expect(result.tags.map((t) => t.tag)).toEqual(["milk chocolate"]);
  });

  it("never suggests a tag outside the item's type mask, whatever the decider answers", async () => {
    // Orange peel is not a wine tag: it is not asked, and an answer under its
    // key is not read.
    expect(flavourTagsFor("WINE").some((t) => t.id === "orange_peel")).toBe(
      false,
    );
    const { requests, suggest } = fakeDecider(
      { t_cherry: 0.9 },
      { t_orange_peel: noul(0.99) },
    );
    const result = await ask(suggest, "orange peel and cherry", "WINE");
    expect(Object.keys(requests[0]?.questions ?? {})).not.toContain(
      "t_orange_peel",
    );
    expect(result.tags.map((t) => t.tag)).toEqual(["cherry"]);
  });

  it("never suggests a tag already on the log, however it was spelled there", async () => {
    const { suggest } = fakeDecider({ t_cherry: 0.9, t_oak: 0.8 });
    const result = await ask(suggest, "cherry and oak", "WINE", ["  CHERRY "]);
    expect(result.tags.map((t) => t.tag)).toEqual(["oak"]);
  });

  it("drops the parent even when its child is already on the log", async () => {
    const { suggest } = fakeDecider({
      t_chocolate: 0.8,
      t_milk_chocolate: 0.9,
    });
    const result = await ask(suggest, "milk chocolate", "BEER", [
      "milk chocolate",
    ]);
    expect(result).toEqual({ abstained: true, tags: [] });
  });

  it(`keeps at most ${MAX_FLAVOUR_SUGGESTIONS}, the most probable`, async () => {
    // Single-word tags, so `mostSpecific` drops none of them.
    const tags = flavourTagsFor("WINE")
      .filter((t) => !t.label.includes(" "))
      .slice(0, MAX_FLAVOUR_SUGGESTIONS + 3);
    const p = Object.fromEntries(
      tags.map((t, i) => [`t_${t.id}`, 0.6 + i / 100]),
    );
    const { suggest } = fakeDecider(p);
    const result = await ask(suggest, "a long note about many flavours");
    expect(result.tags.map((t) => t.tag)).toEqual(
      tags
        .slice(-MAX_FLAVOUR_SUGGESTIONS)
        .reverse()
        .map((t) => t.label.toLowerCase()),
    );
  });

  it("a paraphrased note (no lexicon word) returns the decided tag with empty evidence", async () => {
    const note = "Like biting into a Black Forest gateau, and a cedar box";
    const { suggest } = fakeDecider({ t_cherry: 0.81, t_oak: 0.64 });
    expect(await ask(suggest, note)).toEqual({
      abstained: false,
      tags: [
        { tag: "cherry", evidence: "" },
        { tag: "oak", evidence: "" },
      ],
    });
  });

  it("abstains without a call on a note too short to name a flavour", async () => {
    const { requests, suggest } = fakeDecider({ t_cherry: 0.9 });
    expect(await ask(suggest, "ok")).toEqual({ abstained: true, tags: [] });
    expect(requests).toHaveLength(0);
  });

  it("abstains when nothing clears the floor", async () => {
    const { suggest } = fakeDecider({ t_cherry: 0.49 });
    expect(await ask(suggest, "great night with friends")).toEqual({
      abstained: true,
      tags: [],
    });
  });

  it("a failed decision call fails the suggestion (L5)", async () => {
    const failing: Decider = {
      name: "gemini-decisions",
      decide: async () => {
        throw new Error("402 billing");
      },
    };
    await expect(
      decisionFlavourTags(() => failing)(ctx, {
        note: "cherry and oak",
        itemType: "WINE",
        existing: [],
      }),
    ).rejects.toThrow("402 billing");
  });
});

describe("flavourTagsDecision", () => {
  it("builds with no generative provider and asks flavour_tag_decision (L18)", async () => {
    const seams: string[] = [];
    const decider: Decider = {
      name: "gemini-decisions",
      decide: async () => ({ answers: {}, inputTokens: 0, model: "m" }),
    };
    const built = flavourTagsDecision({
      decider: (seam) => {
        seams.push(seam);
        return () => decider;
      },
      generative: null,
      loadImages: async () => [],
    });
    expect(typeof built).toBe("function");
    expect(seams).toEqual(["flavour_tag_decision"]);
  });
});
