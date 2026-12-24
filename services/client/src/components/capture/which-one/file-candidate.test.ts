import { describe, expect, test } from "bun:test";
import { addRefused } from "@/components/common/OnboardingWizard/draft-bottles";
import {
  answerNone,
  type CandidateItem,
  fileCandidate,
  type ResolveCandidate,
} from "./file-candidate";

const A: CandidateItem = { id: "item-a", type: "WINE", name: "A" };
const B: CandidateItem = { id: "item-b", type: "WINE", name: "B" };
const STRANGER: CandidateItem = { id: "item-x", type: "WINE", name: "X" };

type Add = Parameters<typeof fileCandidate>[0]["add"];

const recorder = () => {
  const calls: string[] = [];
  const adds: Parameters<Add>[] = [];
  const resolves: Parameters<ResolveCandidate>[0][] = [];
  const add: Add = async (cellarId, quantity) => {
    calls.push("add");
    adds.push([cellarId, quantity]);
    return cellarId === null
      ? { count: 0, cellarItemIds: [] }
      : {
          batchId: "batch-1",
          count: quantity,
          cellarItemIds: Array.from(
            { length: quantity },
            (_, n) => `bottle-${n + 1}`,
          ),
        };
  };
  const resolve: ResolveCandidate = async (variables) => {
    calls.push("resolve");
    resolves.push(variables);
    return {
      data: {
        resolveItemOnboardingCandidate: {
          __typename: "ItemOnboardingCandidateResolution",
        },
      },
    };
  };
  return { calls, adds, resolves, add, resolve };
};

describe("fileCandidate (MC-whichone, L66)", () => {
  test("files the bottle into the given cellar before the answer", async () => {
    const r = recorder();
    const filed = await fileCandidate({
      add: r.add,
      resolve: r.resolve,
      onboardingId: "ob-1",
      cellarId: "cellar-mine",
      item: B,
      candidates: [A, B],
    });
    expect(r.calls).toEqual(["add", "resolve"]);
    expect(r.adds).toEqual([["cellar-mine", 1]]);
    expect(r.resolves).toEqual([{ onboardingId: "ob-1", itemId: "item-b" }]);
    expect(filed).toEqual({
      item: B,
      cellarItemId: "bottle-1",
      batchId: "batch-1",
      count: 1,
    });
  });

  test("H-86: a counted draft is one add of its count; refused, it is not answered", async () => {
    const r = recorder();
    let failing = true;
    const file = () =>
      fileCandidate({
        add: async (cellarId, quantity) => {
          if (failing) throw new Error("That bottle wasn’t added.");
          return r.add(cellarId, quantity);
        },
        resolve: r.resolve,
        onboardingId: "ob-1",
        cellarId: "cellar-mine",
        item: B,
        candidates: [A, B],
        quantity: 8,
      });
    await expect(file()).rejects.toThrow("wasn’t added");
    expect(r.resolves).toEqual([]);
    failing = false;
    const filed = await file();
    expect(r.adds).toEqual([["cellar-mine", 8]]);
    expect(filed.count).toBe(8);
    expect(filed.cellarItemId).toBe("bottle-1");
    expect(filed.cellarItemIds).toHaveLength(8);
    expect(r.resolves).toHaveLength(1);
  });

  test("refuses an item that isn't one of the candidates, before any write", async () => {
    const r = recorder();
    await expect(
      fileCandidate({
        add: r.add,
        resolve: r.resolve,
        onboardingId: "ob-1",
        cellarId: "cellar-mine",
        item: STRANGER,
        candidates: [A, B],
      }),
    ).rejects.toThrow("isn't one of");
    expect(r.calls).toEqual([]);
  });

  test("a refused add (not your cellar) throws and never answers", async () => {
    const r = recorder();
    const add: Add = async () => {
      throw addRefused("FORBIDDEN");
    };
    await expect(
      fileCandidate({
        add,
        resolve: r.resolve,
        onboardingId: "ob-1",
        cellarId: "someone-elses",
        item: A,
        candidates: [A],
      }),
    ).rejects.toThrow("Pick another one");
    expect(r.resolves).toEqual([]);
  });

  test("a refused answer throws, so the sheet never reports an add", async () => {
    const r = recorder();
    const resolve: ResolveCandidate = async () => ({
      data: {
        resolveItemOnboardingCandidate: { __typename: "NotFoundError" },
      },
    });
    await expect(
      fileCandidate({
        add: r.add,
        resolve,
        onboardingId: "not-mine",
        cellarId: null,
        item: A,
        candidates: [A],
      }),
    ).rejects.toThrow("isn't yours");
    // No cellar: no bottle is filed, only the answer.
    expect(r.adds).toEqual([[null, 0]]);
  });

  test("VM-4: a refusal never shows the server's words, and says what is in", async () => {
    const r = recorder();
    const resolve: ResolveCandidate = async () => ({
      data: {
        resolveItemOnboardingCandidate: {
          __typename: "ValidationError",
          ...{ message: "item 123 is not one of this onboarding's candidates" },
        },
      },
    });
    const said = (cellarId: string | null) =>
      fileCandidate({
        add: r.add,
        resolve,
        onboardingId: "ob-1",
        cellarId,
        item: A,
        candidates: [A],
      }).catch((error: Error) => error.message);
    expect(await said(null)).toBe(
      "This was already answered somewhere else. Nothing was added.",
    );
    expect(await said("cellar-mine")).toBe(
      "This was already answered somewhere else, and the bottle you added is in the cellar too.",
    );
    await expect(answerNone({ resolve, onboardingId: "ob-1" })).rejects.toThrow(
      "already answered",
    );
  });

  test("None of these answers null", async () => {
    const r = recorder();
    await answerNone({ resolve: r.resolve, onboardingId: "ob-1" });
    expect(r.resolves).toEqual([{ onboardingId: "ob-1", itemId: null }]);
  });
});
