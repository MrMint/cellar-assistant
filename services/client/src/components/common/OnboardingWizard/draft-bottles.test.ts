/** R-32: which bottles a draft files, against a shelf keyed by bottle id. */
import { describe, expect, test } from "bun:test";
import type { Client } from "urql";
import { closedDraft, draftBottleIds } from "./draft-bottles";

const DRAFT = "6f1c4a52-3b0e-4b83-8a57-3f8d0f6c2d01";

const server = (draft: { status: string; reopenCount: number } | null) => {
  const state = { draft, down: false };
  const client = {
    query: () => ({
      toPromise: async () =>
        state.down
          ? {}
          : {
              data: {
                itemOnboarding:
                  state.draft === null
                    ? {
                        __typename: "NotFoundError",
                        code: "NOT_FOUND",
                        message: "no such onboarding",
                      }
                    : { __typename: "ItemOnboarding", ...state.draft },
              },
            },
    }),
  } as unknown as Client;
  return { client, state };
};

describe("draftBottleIds", () => {
  test("a device that opened the draft before an Undo and a re-add files the re-added bottle, not the one taken out", async () => {
    const { client, state } = server({ status: "COMPLETED", reopenCount: 0 });
    const shelf = new Set<string>();
    const add = async () => {
      for (const id of await draftBottleIds(client, DRAFT, 1)) shelf.add(id);
    };
    await add();
    const [takenOut] = shelf;
    shelf.clear();
    state.draft = { status: "NEEDS_DETAILS", reopenCount: 1 };
    await add();
    state.draft = { status: "CONFIRMED", reopenCount: 1 };
    // The other device's Add, from the page it opened at the start.
    await add();
    expect(shelf.size).toBe(1);
    expect(shelf.has(takenOut ?? "")).toBe(false);
  });

  test("three bottles have three ids, and a retry the same three", async () => {
    const { client } = server({ status: "CONFIRMED", reopenCount: 0 });
    const first = await draftBottleIds(client, DRAFT, 3);
    expect(new Set(first).size).toBe(3);
    expect(await draftBottleIds(client, DRAFT, 3)).toEqual(first);
  });

  test("a deleted draft files nothing, and no answer guesses no id", async () => {
    const { client, state } = server({ status: "DISCARDED", reopenCount: 0 });
    await expect(draftBottleIds(client, DRAFT, 1)).rejects.toThrow("deleted");
    state.down = true;
    await expect(draftBottleIds(client, DRAFT, 1)).rejects.toThrow(
      "Couldn’t reach the server",
    );
  });
});

test("only a closed draft has no form", () => {
  const how = (status: string) =>
    closedDraft(DRAFT, { status, reopenCount: 0 } as never)?.how;
  expect(["CONFIRMED", "MATCHED", "DISCARDED"].map(how)).toEqual([
    "finished",
    "finished",
    "deleted",
  ]);
  expect(["COMPLETED", "FAILED", "NEEDS_DETAILS"].map(how)).toEqual(
    Array(3).fill(undefined),
  );
});
