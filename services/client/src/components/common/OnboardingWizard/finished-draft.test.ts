/** R-47: what a finished draft's missing bottles may and may not write. */
import { expect, test } from "bun:test";
import { draftBottleId } from "@cellar-assistant/contracts/onboarding";
import { type DocumentNode, getOperationAST } from "graphql";
import type { Client } from "urql";
import { batchServer, bottlesIn } from "./batch-server.testing";
import { addMissingBottles } from "./finished-draft";

const DRAFT = "6f1c4a52-3b0e-4b83-8a57-3f8d0f6c2d01";
const WINE = "0b7d1f6e-52a4-4c0a-9d3e-7a1b2c3d4e5f";
const PHOTO = "c2a9e0d4-1f3b-4e5a-8b6c-9d0e1f2a3b4c";

type Row = Record<string, unknown>;
const confirmed: Row = {
  __typename: "ItemOnboarding",
  status: "CONFIRMED",
  itemType: "WINE",
  displayName: "Margaux",
  cellarId: "home",
  quantity: 1,
  frontLabelImageId: null,
  reopenCount: 0,
  itemId: WINE,
};
const notFound: Row = { __typename: "NotFoundError", code: "NOT_FOUND" };

/** `then` is the draft at the item's read, after its bottles were looked for;
 * null is an API that doesn't know the field. */
const server = (draft: Row, then: Row | null = draft) => {
  const writes: { name: string; variables: Row }[] = [];
  const nameOf = (document: unknown) =>
    getOperationAST(document as DocumentNode)?.name?.value ?? "";
  const answer = (data: unknown) => {
    const result = Promise.resolve({ data });
    return Object.assign(result, { toPromise: () => result });
  };
  let addLost: "ask" | "answer" | null = null;
  const shelf = new Map<
    string,
    { cellarId: string; item: { id: string; type: string } }
  >();
  const batches = batchServer({
    put: (id, item, cellarId) => shelf.set(id, { cellarId, item }),
    take: (ids) => ids,
  });
  const client = {
    query: (document: unknown, asked: Row) => {
      const name = nameOf(document);
      if (name === "DraftNow") return answer({ itemOnboarding: draft });
      if (name === "DraftItem") {
        return answer(then === null ? undefined : { itemOnboarding: then });
      }
      if (name === "DraftBatch")
        return answer(batches.answers.DraftBatch(asked));
      return answer(bottlesIn(shelf, asked));
    },
    mutation: (document: unknown, variables: Row) => {
      const name = nameOf(document);
      writes.push({ name, variables });
      if (name === "AddBottles") {
        if (addLost === "ask") return answer(undefined);
        const added = batches.answers.AddBottles(variables);
        return answer(addLost === "answer" ? undefined : added);
      }
      return answer({
        attachItemImage: { __typename: "ItemImage", id: "photo" },
      });
    },
  } as unknown as Client;
  return {
    client,
    writes,
    shelf,
    loseAdds: (lost: typeof addLost) => {
      addLost = lost;
    },
  };
};

test("a finished draft's bottle goes in the cellar picked, as its own batch", async () => {
  const { client, writes, shelf } = server({ ...confirmed, reopenCount: 2 });
  const added = await addMissingBottles(client, DRAFT, "cabin");
  expect([...shelf]).toEqual([
    [
      String(added.cellarItemIds[0]),
      { cellarId: "cabin", item: { id: WINE, type: "WINE" } },
    ],
  ]);
  expect(added.count).toBe(1);
  expect(writes).toHaveLength(1);
  expect(writes[0]?.variables).toMatchObject({
    input: { batchId: draftBottleId(DRAFT, 2, 127), quantity: 1 },
  });
});

test("someone else's draft, one reopened or deleted since, and a match write nothing", async () => {
  for (const draft of [
    notFound,
    { ...confirmed, status: "NEEDS_DETAILS", reopenCount: 1 },
    { ...confirmed, status: "DISCARDED" },
    { ...confirmed, status: "MATCHED" },
  ]) {
    const { client, writes } = server(draft);
    await expect(addMissingBottles(client, DRAFT, "home")).rejects.toThrow();
    expect(writes).toEqual([]);
  }
});

test("reopened after its bottles were looked for: nothing is sent, so it keeps its fields", async () => {
  for (const then of [
    { ...confirmed, status: "NEEDS_DETAILS", reopenCount: 1, itemId: null },
    { ...confirmed, reopenCount: 1 },
  ]) {
    const { client, writes } = server(confirmed, then);
    await expect(addMissingBottles(client, DRAFT, "home")).rejects.toThrow(
      /reopened/,
    );
    expect(writes).toEqual([]);
  }
});

test("its item not known (an older API, or not written yet): it says so, and adds nothing", async () => {
  for (const then of [null, { ...confirmed, itemId: null }]) {
    const { client, writes } = server(confirmed, then);
    await expect(addMissingBottles(client, DRAFT, "home")).rejects.toThrow(
      /can't be added right now/,
    );
    expect(writes).toEqual([]);
  }
});

test("sent again after an add that got lost, the label photo asks for the same image row", async () => {
  const { client, writes, shelf, loseAdds } = server({
    ...confirmed,
    frontLabelImageId: PHOTO,
  });
  loseAdds("ask");
  await expect(addMissingBottles(client, DRAFT, "home")).rejects.toThrow();
  loseAdds(null);
  await addMissingBottles(client, DRAFT, "home");
  const photos = writes
    .filter((write) => write.name.includes("Image"))
    .map((write) => (write.variables.input as { imageId?: string }).imageId);
  expect(photos).toHaveLength(2);
  expect(photos[0]).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  expect(photos[1]).toBe(photos[0]);
  expect(shelf.size).toBe(1);
});

test("an add whose answer got lost is in: again adds nothing", async () => {
  const { client, writes, shelf, loseAdds } = server(confirmed);
  loseAdds("answer");
  await expect(addMissingBottles(client, DRAFT, "home")).rejects.toThrow();
  loseAdds(null);
  expect(await addMissingBottles(client, DRAFT, "home")).toEqual({
    count: 0,
    cellarItemIds: [],
  });
  expect(shelf.size).toBe(1);
  expect(writes).toHaveLength(1);
});
