import { describe, expect, test } from "bun:test";
import { draftBottleId } from "@cellar-assistant/contracts/onboarding";
import type { DefaultValuesResult } from "@/components/common/OnboardingWizard/actors/types";
import { emptyDefaults } from "@/components/common/OnboardingWizard/adapter";
import type { CatalogMatch } from "@/components/common/OnboardingWizard/catalog-match";
import { CONFIDENCE_THRESHOLDS } from "@/constants";
import type { AiOutcome } from "@/lib/ai/outcome";
import { LostAnswer, type SettleDeps, settleRead } from "./settle";

const OB_MINE = "0b000000-0000-4000-8000-0000000000aa";

const SURE = CONFIDENCE_THRESHOLDS.HIGH;

const read = (
  patch: Partial<DefaultValuesResult> = {},
): DefaultValuesResult => {
  const defaults = emptyDefaults();
  defaults.values.name = "Corralejo Reposado";
  defaults.brandName = "Corralejo";
  return {
    defaults,
    itemOnboardingId: OB_MINE,
    confidence: SURE,
    labelSent: true,
    ...patch,
  };
};

const outcome = (kind: AiOutcome["kind"]): AiOutcome => ({
  kind,
  title: `${kind} title`,
  message: `${kind} message`,
  retryAt: null,
  canRetry: false,
  tone: "neutral",
});

const match = (exact: boolean): CatalogMatch =>
  ({
    item: { itemId: "item-corralejo", name: "Corralejo Reposado" },
    type: "SPIRIT",
    source: "search",
    exact,
  }) as unknown as CatalogMatch;

const recorder = (found: CatalogMatch | null = null) => {
  const writes: string[] = [];
  const bottles: Parameters<SettleDeps["addBottle"]>[0][] = [];
  const drafts: Parameters<SettleDeps["saveDraft"]>[0][] = [];
  const closes: string[] = [];
  const deps: SettleDeps = {
    lookUp: async () => found,
    addBottle: async (args) => {
      writes.push("add");
      bottles.push(args);
      return args.cellarItemId;
    },
    close: async (id) => {
      writes.push("close");
      closes.push(id);
    },
    saveDraft: async (args) => {
      writes.push("draft");
      drafts.push(args);
    },
  };
  return { deps, writes, bottles, drafts, closes };
};

const AT = { cellarId: "cellar-1", itemType: "WINE" as const };

describe("settleRead", () => {
  test("a spent allowance stops the queue and writes nothing", async () => {
    for (const kind of ["user-cap", "service-budget", "unavailable"] as const) {
      const { deps, writes } = recorder(match(true));
      const result = await settleRead(
        read({ extractionError: outcome(kind) }),
        AT,
        deps,
      );
      // CAPTURE-11: the server kept the photo as a draft; say which.
      expect(result).toMatchObject({
        kind: "stop",
        onboardingId: OB_MINE,
        kept: true,
      });
      expect(writes).toEqual([]);
    }
  });

  test("nothing on the photo fails the row and writes nothing", async () => {
    const { deps, writes } = recorder(match(true));
    const result = await settleRead(
      read({ extractionError: outcome("nothing-read") }),
      AT,
      deps,
    );
    expect(result).toMatchObject({
      kind: "failed",
      reason: "Too blurry to read",
    });
    expect(writes).toEqual([]);
  });

  test("F-3: a read that failed says why and keeps no draft of the picked kind", async () => {
    const { deps, writes } = recorder(match(true));
    const result = await settleRead(
      read({ extractionError: outcome("retryable") }),
      AT,
      deps,
    );
    expect(result).toEqual({
      kind: "failed",
      onboardingId: OB_MINE,
      reason: "Couldn't read the label",
    });
    expect(writes).toEqual([]);
  });

  test("two look-alikes ask Which one? and file nothing", async () => {
    const { deps, writes } = recorder(match(true));
    const result = await settleRead(read({ candidateCount: 2 }), AT, deps);
    expect(result).toMatchObject({
      kind: "which",
      onboardingId: OB_MINE,
      name: "Corralejo Reposado",
      maker: "Corralejo",
    });
    expect(writes).toEqual([]);
  });

  test("one the server is sure of, not filed here, asks: never New (R-510)", async () => {
    const sure = {
      candidateCount: 1,
      duplicateChecked: true,
      topCandidate: { name: "Corralejo Reposado", confidence: 0.97 },
    };
    for (const found of [null, match(false)]) {
      const { deps, writes } = recorder(found);
      expect(await settleRead(read(sure), AT, deps)).toMatchObject({
        kind: "which",
        onboardingId: OB_MINE,
      });
      expect(writes).toEqual([]);
    }
  });

  test("no kind named keeps a draft of its own kind in the batch's cellar", async () => {
    const { deps, writes, drafts } = recorder(match(true));
    const result = await settleRead(read({ unknownKind: true }), AT, deps);
    expect(result.kind).toBe("what");
    expect(writes).toEqual(["draft"]);
    expect(drafts[0]).toMatchObject({
      onboardingId: OB_MINE,
      cellarId: "cellar-1",
      keepKind: true,
    });
  });

  test("a sure read of a catalogue item files one bottle into the batch's cellar", async () => {
    const { deps, writes, bottles, closes } = recorder(match(true));
    const result = await settleRead(read({ itemType: "SPIRIT" }), AT, deps);
    expect(result).toMatchObject({
      kind: "added",
      itemId: "item-corralejo",
      cellarItemId: draftBottleId(OB_MINE, 0),
    });
    expect(writes).toEqual(["add", "close"]);
    expect(bottles).toEqual([
      {
        cellarId: "cellar-1",
        itemId: "item-corralejo",
        itemType: "SPIRIT",
        cellarItemId: draftBottleId(OB_MINE, 0),
      },
    ]);
    expect(closes).toEqual([OB_MINE]);
  });

  test("a near match, or an unsure read, files no bottle", async () => {
    for (const [found, confidence] of [
      [match(false), SURE],
      [match(true), SURE - 0.2],
    ] as const) {
      const { deps, writes } = recorder(found);
      const result = await settleRead(read({ confidence }), AT, deps);
      expect(result.kind).toBe("what");
      expect(writes).toEqual(["draft"]);
    }
  });

  test("R-36: a lost answer sends the same bottle again, never a draft", async () => {
    const { deps, writes, bottles } = recorder(match(true));
    const file = deps.addBottle;
    let lost = 1;
    deps.addBottle = async (args) => {
      const id = await file(args);
      if (lost-- > 0) throw new LostAnswer();
      return id;
    };
    const result = await settleRead(read(), AT, deps);
    expect(result.kind).toBe("added");
    expect(writes).toEqual(["add", "add", "close"]);
    expect(new Set(bottles.map((b) => b.cellarItemId)).size).toBe(1);

    lost = 2;
    await expect(settleRead(read(), AT, deps)).rejects.toBeInstanceOf(
      LostAnswer,
    );
    expect(writes).not.toContain("draft");
  });

  test("a refused bottle waits as a draft instead", async () => {
    const { deps, writes } = recorder(match(true));
    deps.addBottle = async () => {
      writes.push("add");
      throw new Error("That cellar isn't yours.");
    };
    const result = await settleRead(read(), AT, deps);
    expect(result.kind).not.toBe("added");
    expect(writes).toEqual(["add", "draft"]);
  });

  test("a label that names nothing it knows reads as kind's draft", async () => {
    const { deps, drafts } = recorder(null);
    const result = await settleRead(
      read({ itemType: "BEER", confidence: SURE - 0.2 }),
      AT,
      deps,
    );
    expect(result).toMatchObject({ kind: "what", itemType: "BEER" });
    expect(drafts[0]).toMatchObject({ itemType: "BEER", keepKind: false });
  });
});
