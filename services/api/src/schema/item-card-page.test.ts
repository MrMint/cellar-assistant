/**
 * `ItemActor.card` through the `Item` loader: what a list of cards costs,
 * when a list is served from the card and when it is not (`item-card-page.ts`),
 * and that a write in the same mutation document is never answered from the
 * card an earlier field loaded.
 */
import type { ItemCardDto } from "@cellar-assistant/contracts";
import { pageArgs } from "@cellar-assistant/contracts";
import { execute, parse } from "graphql";
import { describe, expect, it } from "vitest";
import { stubSidecar, testContext } from "../testing.ts";
import { schema } from "./index.ts";
import { pageFromCard } from "./item-card-page.ts";

const viewer = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "test@test.com",
  emailVerified: true,
  role: "user" as const,
};

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const wine = (id: string) => ({
  id,
  type: "WINE" as const,
  name: `Wine ${id}`,
  description: null,
  createdAt: "2026-09-09T00:00:00.000Z",
  updatedAt: "2026-09-09T00:00:00.000Z",
  createdById: viewer.id,
  barcodeCode: null,
  country: null,
  vintage: null,
  variety: null,
  region: null,
  style: null,
  alcoholContentPercentage: null,
});

const image = (itemId: string, n: number) => ({
  id: `${itemId}-i${n}`,
  itemId,
  itemType: "WINE" as const,
  fileId: `${itemId}-f${n}`,
  userId: viewer.id,
  isPublic: true,
  placeholder: null,
  createdAt: "2026-09-09T00:00:00.000Z",
  updatedAt: "2026-09-09T00:00:00.000Z",
});

const brand = (itemId: string, n: number) => ({
  id: `${itemId}-b${n}`,
  itemId,
  itemType: "WINE" as const,
  brandId: uuid(900 + n),
  isPrimary: n === 0,
  createdAt: "2026-09-09T00:00:00.000Z",
});

const cardFor = (
  actorId: string,
  images: number,
  brands: number,
): ItemCardDto => {
  const id = actorId.slice("wine:".length);
  const allImages = Array.from({ length: images }, (_, n) => image(id, n));
  const allBrands = Array.from({ length: brands }, (_, n) => brand(id, n));
  return {
    item: wine(id) as unknown as ItemCardDto["item"],
    score: { average: 4, count: 2 },
    myReview: null,
    images: { nodes: allImages.slice(0, 3), totalCount: images },
    brands: { nodes: allBrands.slice(0, 3), totalCount: brands },
  };
};

const run = (document: string, context: ReturnType<typeof testContext>) =>
  execute({ schema, document: parse(document), contextValue: context });

/** What `components/home/queries.ts` and the search cards select, trimmed. */
const CARD_FIELDS = `
  id name
  score { average count }
  myReview { id score }
  images(first: 1) { edges { node { id fileId placeholder } } }
  brands(first: 3) { totalCount edges { node { isPrimary } } }
`;

describe("a page of item cards (perf pass 2026-11-29)", () => {
  it("costs one ItemActor call per card, not five", async () => {
    const ids = Array.from({ length: 20 }, (_, n) => uuid(n + 1));
    const { invoke, calls } = stubSidecar({
      "FavoritesCollectionActor.list": () => ({
        entries: ids.map((id, n) => ({
          cursor: `offset:${n}`,
          node: { type: "WINE", id },
        })),
        hasNextPage: false,
        hasPreviousPage: false,
        totalCount: ids.length,
      }),
      "ItemActor.card": (actorId) => cardFor(actorId, 2, 1),
    });
    const result = await run(
      `{ me { favorites(first: 20) { edges { node { ${CARD_FIELDS} } } } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    const edges = (
      (result.data?.me ?? {}) as {
        favorites: { edges: { node: { id: string; images: unknown } }[] };
      }
    ).favorites.edges;
    expect(edges).toHaveLength(20);
    expect(edges[0]?.node.images).toEqual({
      edges: [
        {
          node: {
            id: `${ids[0]}-i0`,
            fileId: `${ids[0]}-f0`,
            placeholder: null,
          },
        },
      ],
    });

    const itemCalls = calls.filter((c) => c.actorType === "ItemActor");
    // Before: get + score + myReview + images + brands = 100 for 20 cards.
    expect(itemCalls).toHaveLength(20);
    expect(new Set(itemCalls.map((c) => c.method))).toEqual(new Set(["card"]));
    expect(new Set(itemCalls.map((c) => c.actorId)).size).toBe(20);
  });

  it("asks the list's own method when the page reaches past the card", async () => {
    const id = uuid(1);
    const { invoke, calls } = stubSidecar({
      "ItemActor.card": (actorId) => cardFor(actorId, 7, 1),
      "ItemActor.get": () => wine(id),
      "ItemActor.images": () => ({
        entries: Array.from({ length: 7 }, (_, n) => ({
          cursor: `offset:${n}`,
          node: image(id, n),
        })),
        hasNextPage: false,
        hasPreviousPage: false,
        totalCount: 7,
      }),
    });
    const result = await run(
      `{ item(type: WINE, id: "${id}") { ... on QueryItemSuccess { data {
           first: images(first: 1) { totalCount edges { node { id } } }
           all: images(first: 10) { totalCount edges { node { id } } }
           brands(first: 100) { totalCount }
         } } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    const data = (
      (result.data?.item ?? {}) as { data: Record<string, unknown> }
    ).data;
    expect(data.first).toEqual({
      totalCount: 7,
      edges: [{ node: { id: `${id}-i0` } }],
    });
    expect((data.all as { edges: unknown[] }).edges).toHaveLength(7);
    // One brand, and the card holds it: no `brands` call even at first: 100.
    expect(data.brands).toEqual({ totalCount: 1 });
    const methods = calls
      .filter((c) => c.actorType === "ItemActor")
      .map((c) => c.method)
      .filter((m) => m !== "get");
    expect(methods.sort()).toEqual(["card", "images"]);
  });
});

describe("pageFromCard", () => {
  const list = { nodes: ["a", "b", "c"], totalCount: 5 };

  it("serves a window the card holds, with the true totalCount", () => {
    expect(pageFromCard(list, pageArgs({ first: 1 }))).toEqual({
      entries: [{ cursor: "offset:0", node: "a" }],
      hasNextPage: true,
      hasPreviousPage: false,
      totalCount: 5,
    });
    expect(
      pageFromCard(list, pageArgs({ first: 2, after: "offset:0" })),
    ).toMatchObject({ entries: [{ node: "b" }, { node: "c" }] });
  });

  it("declines a window that reaches past the cap", () => {
    expect(pageFromCard(list, pageArgs({ first: 4 }))).toBeNull();
    expect(
      pageFromCard(list, pageArgs({ first: 1, after: "offset:2" })),
    ).toBeNull();
  });

  it("serves anything from a card that holds the whole list", () => {
    const whole = { nodes: ["a", "b"], totalCount: 2 };
    expect(pageFromCard(whole, pageArgs({ first: 100 }))).toMatchObject({
      entries: [{ node: "a" }, { node: "b" }],
      hasNextPage: false,
      totalCount: 2,
    });
  });
});

describe("a mutation document and the Item loader", () => {
  const id = uuid(1);
  const review = {
    id: "r1",
    itemId: id,
    itemType: "WINE" as const,
    userId: viewer.id,
    score: 4.5,
    text: null,
    createdAt: "2026-09-09T00:00:00.000Z",
    updatedAt: "2026-09-09T00:00:00.000Z",
  };

  it("the root item is one card call, no get", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemActor.card": (actorId) => cardFor(actorId, 1, 1),
    });
    const result = await run(
      `{ item(type: WINE, id: "${id}") { ... on QueryItemSuccess { data {
           ${CARD_FIELDS}
         } } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(calls.map((c) => `${c.actorType}.${c.method}`)).toEqual([
      "ItemActor.card",
    ]);
  });

  it("a write clears the item's loader key, so a later field reads fresh", async () => {
    let reviewed = false;
    const { invoke, calls } = stubSidecar({
      "ItemActor.update": () => wine(id),
      "ItemActor.addReview": () => {
        reviewed = true;
        return review;
      },
      "ItemActor.card": (actorId) => ({
        ...cardFor(actorId, 0, 0),
        myReview: reviewed ? review : null,
      }),
    });
    const result = await run(
      `mutation {
         before: updateItem(type: WINE, itemId: "${id}", input: {}) {
           ... on MutationUpdateItemSuccess { data { myReview { id } } }
         }
         review: addItemReview(type: WINE, itemId: "${id}", input: { score: 4.5 }) {
           ... on ItemReview { id }
         }
         after: updateItem(type: WINE, itemId: "${id}", input: {}) {
           ... on MutationUpdateItemSuccess { data { myReview { id } } }
         }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data).toMatchObject({
      before: { data: { myReview: null } },
      after: { data: { myReview: { id: "r1" } } },
    });
    expect(calls.filter((c) => c.method === "card")).toHaveLength(2);
  });
});
