/** R-32: which bottles a draft files, against a shelf keyed by bottle id. */
import { describe, expect, test } from "bun:test";
import { draftBottleId } from "@cellar-assistant/contracts/onboarding";
import type { Client } from "urql";
import {
  AlreadyAddedError,
  closedDraft,
  DraftClosedError,
  draftBottleIds,
  findAlreadyAdded,
} from "./draft-bottles";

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
  const how = (status: string) => closedDraft(DRAFT, { status } as never)?.how;
  expect(["CONFIRMED", "MATCHED", "DISCARDED"].map(how)).toEqual([
    "finished",
    "finished",
    "deleted",
  ]);
  expect(["COMPLETED", "FAILED", "NEEDS_DETAILS"].map(how)).toEqual(
    Array(3).fill(undefined),
  );
});

describe("WM-1: another drink holds the draft's bottles", () => {
  type Shelf = Record<string, Record<string, string>>;
  /** `cellars`: the drink each bottle holds, by cellar and bottle id. */
  const shelved = (cellars: Shelf | null, draft: object = {}) => {
    const now = { status: "COMPLETED", reopenCount: 0, quantity: 2, ...draft };
    const query = (_: unknown, asked: Record<string, string>) => ({
      toPromise: async () => {
        if (!("id0" in asked)) {
          return {
            data: { itemOnboarding: { __typename: "ItemOnboarding", ...now } },
          };
        }
        if (cellars === null) return {};
        const edges = Object.entries(cellars).map(([id, bottles]) => ({
          node: {
            id,
            ...Object.fromEntries(
              [0, 1, 2, 3, 4, 5].map((n) => {
                const bottle = asked[`id${n}`] ?? "";
                const of = bottles[bottle];
                return [
                  `bottle${n}`,
                  of === undefined
                    ? null
                    : {
                        id: bottle,
                        item: { id: of, type: "WINE", name: `Wine ${of}` },
                      },
                ];
              }),
            ),
          },
        }));
        return {
          data: { myCellars: { __typename: "CellarConnection", edges } },
        };
      },
    });
    return { query } as unknown as Client;
  };
  const bottle = (n: number, reopenCount = 0) =>
    draftBottleId(DRAFT, reopenCount, n);
  const add = (client: Client, quantity = 2) =>
    draftBottleIds(client, DRAFT, quantity, false, "b");

  test("it is refused by name and count, across cellars, with what Undo needs", async () => {
    const client = shelved({
      home: { [bottle(0)]: "a" },
      cabin: { [bottle(1)]: "a" },
    });
    const refused = await add(client).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(AlreadyAddedError);
    const { message, added } = refused as AlreadyAddedError;
    expect(message).toBe("2 bottles of Wine a were already added");
    expect([...added.cellars]).toEqual([
      ["home", [bottle(0)]],
      ["cabin", [bottle(1)]],
    ]);
  });

  test("one bottle is one, and the add that asks for no bottle is refused too", async () => {
    const client = shelved({ home: { [bottle(0)]: "a" } });
    await expect(add(client, 0)).rejects.toThrow(
      "1 bottle of Wine a was already added",
    );
  });

  test("more than one read holds are all counted", async () => {
    const all = Object.fromEntries(
      Array.from({ length: 8 }, (_, n) => [bottle(n), "a"]),
    );
    const found = await findAlreadyAdded(
      shelved({ home: all }, { quantity: 1 }),
      DRAFT,
    );
    expect(found?.message).toBe("8 bottles of Wine a were already added");
  });

  test("the same drink is a retry, and bottles taken out before an Undo don't count", async () => {
    expect(await add(shelved({ home: { [bottle(0)]: "b" } }))).toEqual([
      bottle(0),
      bottle(1),
    ]);
    const undone = shelved({ home: { [bottle(0)]: "a" } }, { reopenCount: 1 });
    expect(await add(undone)).toEqual([bottle(0, 1), bottle(1, 1)]);
  });

  test("a shelf that can't be read is not an empty one", async () => {
    await expect(add(shelved(null))).rejects.toThrow(
      "Couldn’t reach the server",
    );
    expect(await findAlreadyAdded(shelved(null), DRAFT)).toBeNull();
  });
});

/** XA-2, XA-3, XA-7: two tabs answer one draft at once with different drinks. */
describe("another tab's pick", () => {
  const [first, second] = [0, 1].map((n) => draftBottleId(DRAFT, 0, n));
  /** The draft and shelf as each look finds them; the last one stands. */
  const looks = (
    seen: { status: string; bottles: number }[],
    name = "Wine a",
  ) => {
    let look = -1;
    const query = (_: unknown, asked: Record<string, string>) => ({
      toPromise: async () => {
        if (!("id0" in asked)) {
          look += 1;
          const { status } = seen[Math.min(look, seen.length - 1)] ?? {};
          const draft = { status, reopenCount: 0, quantity: 2 };
          return {
            data: {
              itemOnboarding: { __typename: "ItemOnboarding", ...draft },
            },
          };
        }
        const { bottles = 0 } = seen[Math.min(look, seen.length - 1)] ?? {};
        const node = Object.fromEntries(
          [first, second]
            .slice(0, bottles)
            .filter((id) => Object.values(asked).includes(id ?? ""))
            .map((id, n) => [
              `bottle${n}`,
              {
                id,
                createdAt: new Date().toISOString(),
                item: { id: "a", type: "WINE", name },
              },
            ]),
        );
        return {
          data: {
            myCellars: {
              __typename: "CellarConnection",
              edges: [{ node: { id: "home", ...node } }],
            },
          },
        };
      },
    });
    return { query } as unknown as Client;
  };

  test("XA-2: still landing, it is waited for: the count is whole", async () => {
    const client = looks([
      { status: "COMPLETED", bottles: 1 },
      { status: "COMPLETED", bottles: 2 },
    ]);
    const found = await findAlreadyAdded(client, DRAFT, "b");
    expect(found).toBeInstanceOf(AlreadyAddedError);
    expect(found?.message).toBe("2 bottles of Wine a were already added");
  });

  test("XA-2, XA-3: closed by then, it is named, and nothing is there to undo", async () => {
    const client = looks([
      { status: "COMPLETED", bottles: 1 },
      { status: "MATCHED", bottles: 2 },
    ]);
    const found = await findAlreadyAdded(client, DRAFT, "b");
    expect(found).toBeInstanceOf(DraftClosedError);
    expect(found?.message).toBe(
      "Already added somewhere else: 2 bottles of Wine a",
    );
  });

  test("XA-3: closed before the add, it is named too", async () => {
    const client = looks([{ status: "MATCHED", bottles: 2 }]);
    await expect(draftBottleIds(client, DRAFT, 2, true, "b")).rejects.toThrow(
      "Already added somewhere else: 2 bottles of Wine a",
    );
    await expect(draftBottleIds(client, DRAFT, 2, true, "a")).rejects.toThrow(
      "This draft is already finished.",
    );
  });

  test("XA-7: a long name comes last, where a toast may cut it", async () => {
    const name = "Buffalo Trace Kentucky Straight Bourbon Whiskey";
    const client = looks([{ status: "COMPLETED", bottles: 2 }], name);
    expect((await findAlreadyAdded(client, DRAFT, "b"))?.message).toBe(
      `Already added: 2 bottles of ${name}`,
    );
  });
});
