import { describe, expect, test } from "bun:test";
import {
  type AddBottle,
  answerNone,
  type CandidateItem,
  fileCandidate,
  type ResolveCandidate,
} from "./file-candidate";

const A: CandidateItem = { id: "item-a", type: "WINE", name: "A" };
const B: CandidateItem = { id: "item-b", type: "WINE", name: "B" };
const STRANGER: CandidateItem = { id: "item-x", type: "WINE", name: "X" };

const bottleIds = async () => ["bottle-1"];

const recorder = () => {
  const calls: string[] = [];
  const adds: Parameters<AddBottle>[0][] = [];
  const resolves: Parameters<ResolveCandidate>[0][] = [];
  const add: AddBottle = async (variables) => {
    calls.push("add");
    adds.push(variables);
    return {
      data: {
        addItemToCellar: {
          __typename: "CellarItem",
          id: variables.input.cellarItemId,
        },
      },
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
      bottleIds: async () => ["bottle-1"],
    });
    expect(r.calls).toEqual(["add", "resolve"]);
    expect(r.adds).toEqual([
      {
        cellarId: "cellar-mine",
        input: {
          item: { id: "item-b", type: "WINE" },
          cellarItemId: "bottle-1",
        },
      },
    ]);
    expect(r.resolves).toEqual([{ onboardingId: "ob-1", itemId: "item-b" }]);
    expect(filed).toEqual({ item: B, cellarItemId: "bottle-1" });
  });

  test("H-86: a counted draft lands its count once, a retry included", async () => {
    const r = recorder();
    const shelf = new Set<string>();
    let failing = true;
    const add: AddBottle = async (variables) => {
      const id = variables.input.cellarItemId;
      if (failing && id === "bottle-7") {
        return { data: { addItemToCellar: { __typename: "ConflictError" } } };
      }
      shelf.add(id);
      return r.add(variables);
    };
    const file = () =>
      fileCandidate({
        add,
        resolve: r.resolve,
        onboardingId: "ob-1",
        cellarId: "cellar-mine",
        item: B,
        candidates: [A, B],
        quantity: 8,
        bottleIds: async (count) =>
          Array.from({ length: count }, (_, index) => `bottle-${index}`),
      });
    await expect(file()).rejects.toThrow();
    expect(r.resolves).toEqual([]);
    failing = false;
    const filed = await file();
    expect(shelf.size).toBe(8);
    expect(filed.cellarItemId).toBe("bottle-0");
    expect(filed.cellarItemIds).toEqual([...shelf].sort());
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
        bottleIds,
      }),
    ).rejects.toThrow("isn't one of");
    expect(r.calls).toEqual([]);
  });

  test("a refused add (not your cellar) throws and never answers", async () => {
    const r = recorder();
    const add: AddBottle = async () => ({
      data: {
        addItemToCellar: { __typename: "ForbiddenError", message: "no" },
      },
    });
    await expect(
      fileCandidate({
        add,
        resolve: r.resolve,
        onboardingId: "ob-1",
        cellarId: "someone-elses",
        item: A,
        candidates: [A],
        bottleIds,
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
        bottleIds,
      }),
    ).rejects.toThrow("isn't yours");
    // No cellar: no bottle is filed, only the answer.
    expect(r.adds).toEqual([]);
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
        bottleIds,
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
