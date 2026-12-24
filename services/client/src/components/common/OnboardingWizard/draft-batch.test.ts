/** Q1: a draft's bottles are one batch, whatever is sent, lost or sent again. */
import { beforeEach, describe, expect, test } from "bun:test";
import { draftBottleId } from "@cellar-assistant/contracts/onboarding";
import { type DocumentNode, getOperationAST } from "graphql";
import type { Client } from "urql";
import { batchServer, bottlesIn } from "./batch-server.testing";
import { draftAdder } from "./draft-batch";
import {
  addRefused,
  DraftClosedError,
  findAlreadyAdded,
  requireNoneIn,
} from "./draft-bottles";

const DRAFT = "6f1c4a52-3b0e-4b83-8a57-3f8d0f6c2d01";
const WINE = { id: "w1", type: "WINE" } as const;
const BEER = { id: "b1", type: "BEER" } as const;
type Row = Record<string, unknown>;

const shelf = new Map<
  string,
  { cellarId: string; item: { id: string; type: string } }
>();
const batches = batchServer({
  put: (id, item, cellarId) => shelf.set(id, { cellarId, item }),
  take: (ids) => ids.filter((id) => shelf.delete(id)),
  refuses: (cellarId) => cellarId === "theirs",
});
let draft: Row = {};
/** The next answer to this name never arrives, though it was carried out. */
let lost: string | null = null;
let sent: string[] = [];

const ask = (document: unknown, variables: Row) => {
  const name = getOperationAST(document as DocumentNode)?.name?.value ?? "";
  sent.push(name);
  const data =
    name in batches.answers
      ? batches.answers[name as keyof typeof batches.answers](variables)
      : name === "DraftNow"
        ? { itemOnboarding: draft }
        : bottlesIn(shelf, variables);
  const gone = lost === name;
  if (gone) lost = null;
  const result = Promise.resolve(
    gone ? { error: { message: "gone", graphQLErrors: [] } } : { data },
  );
  return Object.assign(result, { toPromise: () => result });
};
const client = { query: ask, mutation: ask } as unknown as Client;
const add = (item: typeof WINE | typeof BEER = WINE) =>
  draftAdder(client, client, DRAFT, item);
const adds = () => sent.filter((name) => name === "AddBottles").length;

beforeEach(() => {
  shelf.clear();
  batches.reset();
  lost = null;
  sent = [];
  draft = {
    __typename: "ItemOnboarding",
    status: "NEEDS_DETAILS",
    itemType: "WINE",
    displayName: "Margaux",
    cellarId: "home",
    quantity: 1,
    reopenCount: 0,
  };
});

describe("a draft's add", () => {
  test("a lost answer, then another number: what landed is answered, and no more go in", async () => {
    lost = "AddBottles";
    await expect(add()("home", 3)).rejects.toThrow(/Couldn’t reach the server/);
    expect(shelf.size).toBe(3);
    const again = await add()("home", 5);
    expect(again.count).toBe(3);
    expect(again.batchId).toBe(draftBottleId(DRAFT, 0, 127));
    expect(again.cellarItemIds).toEqual([...shelf.keys()]);
    expect(shelf.size).toBe(3);
  });

  test("a lost answer, then another cellar: refused, and none go in twice", async () => {
    lost = "AddBottles";
    await expect(add()("home", 2)).rejects.toThrow();
    await expect(add()("lake", 2)).rejects.toThrow(
      addRefused("CONFLICT").message,
    );
    expect([...shelf.values()].map(({ cellarId }) => cellarId)).toEqual([
      "home",
      "home",
    ]);
  });

  test("a cellar it can't go in keeps nothing: the next one takes them", async () => {
    await expect(add()("theirs", 2)).rejects.toThrow(/add to that cellar/);
    expect((await add()("home", 2)).count).toBe(2);
    expect(shelf.size).toBe(2);
  });

  test("bottles that went in one by one before count toward the number", async () => {
    const before = [0, 1].map((n) => draftBottleId(DRAFT, 0, n));
    for (const id of before) shelf.set(id, { cellarId: "home", item: WINE });
    const filed = await add()("home", 5);
    expect(filed.count).toBe(5);
    expect(shelf.size).toBe(5);
    expect(filed.cellarItemIds).toEqual([...shelf.keys()]);
    // Its batch is three of the five: an Undo by it would leave two.
    expect(filed.batchId).toBeUndefined();
    expect(await add()("home", 2)).toEqual({ count: 2, cellarItemIds: before });
    expect(adds()).toBe(1);
  });

  test("undone, it goes in again, as the next batch", async () => {
    const first = await add()("home", 2);
    batches.answers.UndoBatch({ id: first.batchId });
    expect(shelf.size).toBe(0);
    const second = await add()("home", 2);
    expect(second.batchId).toBe(draftBottleId(DRAFT, 0, 126));
    expect(shelf.size).toBe(2);
  });

  test("some didn't go in: again adds those, never more", async () => {
    batches.fail(1);
    expect((await add()("home", 3)).count).toBe(2);
    batches.fail(0);
    expect((await add()("home", 3)).count).toBe(3);
    expect(shelf.size).toBe(3);
  });

  test("the ids are asked for twice, since Undo needs them", async () => {
    const adding = add();
    await adding("home", 1);
    shelf.clear();
    batches.reset();
    draft = { ...draft, reopenCount: 1 };
    // Lost: the read after the add, not the look before it.
    const { AddBottles } = batches.answers;
    batches.answers.AddBottles = (v) => {
      lost = "DraftBatch";
      return AddBottles(v);
    };
    const filed = await adding("home", 2);
    batches.answers.AddBottles = AddBottles;
    expect(filed.cellarItemIds).toEqual([...shelf.keys()]);
  });

  test("WM-1: another drink's batch stops a pick, a form's Add and Add new", async () => {
    await add(WINE)("home", 2);
    sent = [];
    const into = add(BEER);
    await expect(into("home", 2)).rejects.toThrow();
    await expect(into(null, 2)).rejects.toThrow();
    // The form and Add new have no drink yet: any bottle stops them.
    await expect(requireNoneIn(client, DRAFT)).rejects.toThrow();
    expect(adds()).toBe(0);
    expect(shelf.size).toBe(2);
    const found = await findAlreadyAdded(client, DRAFT, BEER.id);
    expect(found?.added).toMatchObject({
      item: { id: WINE.id },
      batchId: draftBottleId(DRAFT, 0, 127),
    });
    expect(found).not.toBeInstanceOf(DraftClosedError);
  });

  test("with nothing in, the form and Add new go on", async () => {
    await requireNoneIn(client, DRAFT);
    expect(shelf.size).toBe(0);
  });
});
