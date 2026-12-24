import { afterEach, describe, expect, test } from "bun:test";
import { type DocumentNode, getOperationAST } from "graphql";
import type { Client } from "urql";
import { batchServer } from "@/components/common/OnboardingWizard/batch-server.testing";
import {
  SomeStayed,
  UndoUnfinished,
} from "@/components/common/OnboardingWizard/undo-file";
import { captureDepsFor, draftHref } from "./capture-deps";

const decoder = globalThis.createImageBitmap;
afterEach(() => {
  globalThis.createImageBitmap = decoder;
});

describe("CAPTURE-24: a file that isn't a photo is never sent", () => {
  const client = new Proxy({} as Client, {
    get: () => {
      throw new Error("reached the server");
    },
  });
  const { capture } = captureDepsFor(client, "WINE", async () => null);
  const context = { cellarId: "c1", rowId: "r1" };

  test("an empty .jpg, and one that doesn't decode", async () => {
    globalThis.createImageBitmap = (async () => {
      throw new Error("not an image");
    }) as typeof createImageBitmap;
    for (const body of [[], ["not a photo"]]) {
      const file = new File(body, "label.jpg", { type: "image/jpeg" });
      expect(await capture(file, context)).toEqual({
        kind: "failed",
        reason: "This file isn't a photo",
      });
    }
  });

  test("a HEIC, which not every browser decodes, goes on to the server", async () => {
    const file = new File(["x"], "label.heic", { type: "image/heic" });
    expect(capture(file, context)).rejects.toThrow();
  });
});

test("R-6: Undo right after Add new waits for the bottle, in the run's cellar", async () => {
  const client = {
    mutation: () => ({
      toPromise: async () => ({
        data: {
          removeItemFromCellar: {
            __typename: "NotFoundError",
            code: "NOT_FOUND",
            message: "cellar_item b1 is not in cellar c1",
          },
        },
      }),
    }),
  } as unknown as Client;
  const asked: unknown[] = [];
  const { undo } = captureDepsFor(client, "WINE", async (...ask) => {
    asked.push(ask);
    return { removed: 1, kept: 0, missing: 0 };
  });
  await undo({ cellarId: "c1", cellarItemId: "b1" });
  expect(asked).toEqual([["c1", ["b1"], { awaitFiling: true }]]);
});

test("Undo of an Add new puts its draft back on To finish", async () => {
  const sent: unknown[] = [];
  const client = {
    mutation: (_: unknown, variables: unknown) => ({
      toPromise: async () => {
        sent.push(variables);
        return {
          data: {
            reopenDraft: { __typename: "ItemOnboarding", cellarId: "c1" },
          },
        };
      },
    }),
  } as unknown as Client;
  const { undo } = captureDepsFor(client, "WINE", async () => ({
    removed: 1,
    kept: 0,
    missing: 0,
  }));
  await undo({ cellarId: "c1", cellarItemId: "b1", draftId: "ob-1" });
  expect(sent).toEqual([{ onboardingId: "ob-1" }]);
  // The bottle stayed: so does the draft's answer.
  const { undo: stuck } = captureDepsFor(client, "WINE", async () => null);
  await expect(
    stuck({ cellarId: "c1", cellarItemId: "b1", draftId: "ob-1" }),
  ).rejects.toThrow("Not sure it came back out. Try again.");
  expect(sent).toHaveLength(1);
});

describe("Undo of a look-alike of 3 goes by its batch", () => {
  const run = async (opened: number) => {
    const shelf = new Set<string>();
    const batches = batchServer({
      put: (id) => shelf.add(id),
      take: (ids) => ids.slice(opened).filter((id) => shelf.delete(id)),
    });
    batches.answers.AddBottles({
      input: {
        batchId: "batch-1",
        cellarId: "c1",
        item: { id: "w1", type: "WINE" },
        quantity: 3,
      },
    });
    const saved: unknown[] = [];
    const client = {
      mutation: (document: DocumentNode, variables: { input?: unknown }) => {
        const name = getOperationAST(document)?.name?.value;
        if (variables.input !== undefined) saved.push(variables.input);
        const data =
          name === "UndoBatch"
            ? batches.answers.UndoBatch(variables)
            : {
                reopenDraft: { __typename: "ItemOnboarding", cellarId: "c1" },
                saveDraft: { __typename: "ItemOnboarding" },
              };
        const result = Promise.resolve({ data });
        return Object.assign(result, { toPromise: () => result });
      },
    } as unknown as Client;
    const byId: unknown[] = [];
    const { undo } = captureDepsFor(client, "WINE", async (...ask) => {
      byId.push(ask);
      return null;
    });
    const answer = undo({
      cellarId: "c1",
      cellarItemId: "b1",
      batchId: "batch-1",
      draftId: "ob-1",
    });
    return { answer, shelf, byId, saved };
  };

  test("all three come out, and none is asked for by its id", async () => {
    const { answer, shelf, byId } = await run(0);
    await answer;
    expect(shelf.size).toBe(0);
    expect(byId).toEqual([]);
  });

  test("one opened since stays, and it says so; the draft counts the two", async () => {
    const { answer, shelf, byId, saved } = await run(1);
    const failure = await answer.catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(SomeStayed);
    expect((failure as Error).message).toBe(
      "Took back 2. 1 was opened, logged or moved, so it stayed.",
    );
    expect(shelf.size).toBe(1);
    expect(byId).toEqual([]);
    expect(saved).toEqual([expect.objectContaining({ quantity: 2 })]);
  });
});

describe("H-165: the batch camera's Undo with an answer lost", () => {
  const batch = (draft: boolean, alreadyDraft = true) => {
    const state = { shelf: new Set<string>(), waits: false, lost: "" };
    const lose = (what: string) => {
      if (state.lost !== what) return false;
      state.lost = "";
      return true;
    };
    const client = {
      mutation: () => ({
        toPromise: async () => {
          state.waits = alreadyDraft;
          if (lose("reopen")) return {};
          return {
            data: {
              reopenDraft: alreadyDraft
                ? { __typename: "ItemOnboarding", cellarId: "c1" }
                : { __typename: "ConflictError", code: "CONFLICT" },
            },
          };
        },
      }),
    } as unknown as Client;
    const { undo } = captureDepsFor(client, "WINE", async (_, ids) => {
      const removed = ids.filter((id) => state.shelf.delete(id)).length;
      if (lose("take-back")) return null;
      return { removed, kept: 0, missing: ids.length - removed };
    });
    const bottle = {
      cellarId: "c1",
      cellarItemId: "b1",
      ...(draft ? { draftId: "ob-1" } : { cellarItemIds: ["b1", "b2"] }),
    };
    return { state, undo: () => undo(bottle) };
  };

  for (const lost of ["take-back", "reopen"]) {
    test(`${lost} lost, twice over: Try again finishes both halves`, async () => {
      const { state, undo } = batch(true);
      for (const _ of ["add", "add again"]) {
        state.shelf.add("b1");
        state.waits = false;
        state.lost = lost;
        await expect(undo()).rejects.toBeInstanceOf(UndoUnfinished);
        await undo();
        expect(state.shelf.size).toBe(0);
        expect(state.waits).toBe(true);
      }
    });
  }

  test("a photo with no draft: asked again, what is gone came out", async () => {
    const { state, undo } = batch(false);
    for (const _ of ["add", "add again"]) {
      state.shelf.add("b1").add("b2");
      state.lost = "take-back";
      await expect(undo()).rejects.toThrow("Not sure they came back out.");
      await undo();
      expect(state.shelf.size).toBe(0);
    }
  });

  test("R-308: one that was never a draft is taken out, with no error", async () => {
    const { state, undo } = batch(true, false);
    state.shelf.add("b1");
    await undo();
    expect(state.shelf.size).toBe(0);
  });
});

describe("draftHref", () => {
  test("CAPTURE-9: names the kind when the read gave one", () => {
    expect(draftHref("c1", "o1", "SPIRIT")).toBe(
      "/cellars/c1/items/add?draft=o1&type=SPIRIT",
    );
    expect(draftHref("c1", "o1")).toBe("/cellars/c1/items/add?draft=o1");
  });
});
