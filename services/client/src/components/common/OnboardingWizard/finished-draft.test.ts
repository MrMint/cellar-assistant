/** R-47: what a finished draft's missing bottles may and may not write. */
import { expect, test } from "bun:test";
import { draftBottleId } from "@cellar-assistant/contracts/onboarding";
import { type DocumentNode, getOperationAST } from "graphql";
import type { Client } from "urql";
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
  const answer = (data: unknown) => ({ toPromise: async () => ({ data }) });
  let addLost = false;
  const client = {
    query: (document: unknown) => {
      const name = nameOf(document);
      if (name === "DraftNow") return answer({ itemOnboarding: draft });
      if (name === "DraftItem") {
        return answer(then === null ? undefined : { itemOnboarding: then });
      }
      return answer({
        myCellars: { __typename: "CellarConnection", edges: [] },
      });
    },
    mutation: (document: unknown, variables: Row) => {
      const name = nameOf(document);
      writes.push({ name, variables });
      const input = variables.input as { cellarItemId?: string };
      if (input.cellarItemId === undefined) {
        return answer({
          attachItemImage: { __typename: "ItemImage", id: "photo" },
        });
      }
      return answer(
        addLost
          ? undefined
          : {
              addItemToCellar: {
                __typename: "CellarItem",
                id: input.cellarItemId,
              },
            },
      );
    },
  } as unknown as Client;
  return {
    client,
    writes,
    loseAdds: (lost: boolean) => {
      addLost = lost;
    },
  };
};

test("a finished draft's bottle goes in the cellar picked, under its own id", async () => {
  const { client, writes } = server({ ...confirmed, reopenCount: 2 });
  const id = draftBottleId(DRAFT, 2);
  expect(await addMissingBottles(client, DRAFT, "cabin")).toEqual([id]);
  expect(writes).toHaveLength(1);
  expect(writes[0]?.variables).toMatchObject({
    cellarId: "cabin",
    input: { cellarItemId: id, item: { id: WINE, type: "WINE" } },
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

test("sent again after a lost answer, the label photo asks for the same image row", async () => {
  const { client, writes, loseAdds } = server({
    ...confirmed,
    frontLabelImageId: PHOTO,
  });
  loseAdds(true);
  await expect(addMissingBottles(client, DRAFT, "home")).rejects.toThrow();
  loseAdds(false);
  await addMissingBottles(client, DRAFT, "home");
  const photos = writes
    .filter((write) => write.name.includes("Image"))
    .map((write) => (write.variables.input as { imageId?: string }).imageId);
  expect(photos).toHaveLength(2);
  expect(photos[0]).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  expect(photos[1]).toBe(photos[0]);
});
