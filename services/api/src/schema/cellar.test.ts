/**
 * The cellar schema, executed against a stub sidecar (B1).
 *
 * `services/actors/src/actors/cellar-actor.test.ts` proves the behaviour against
 * real Postgres — visibility, the owner-set transaction, `bulkCheckIn`'s
 * friend rule. This file proves the half that lives here: that each field is
 * one actor call with `ctx` first and the arguments after it, that child lists
 * are connections paged from the owner (§1.5), that `CellarItem.item` goes
 * through the shared `Item` DataLoader, and that a typed actor error lands on
 * the `<Command>Result` union rather than in `errors` (§8.3).
 */
import type { CellarItemsArgs, PageArgs } from "@cellar-assistant/contracts";
import {
  ConflictError,
  ForbiddenError,
  itemActorId,
  NotFoundError,
  offsetPage,
} from "@cellar-assistant/contracts";
import { execute, parse } from "graphql";
import { describe, expect, it } from "vitest";
import { stubSidecar, testContext } from "../testing.ts";
import { schema } from "./index.ts";

const run = (document: string, context: ReturnType<typeof testContext>) =>
  execute({ schema, document: parse(document), contextValue: context });

const viewer = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "test@test.com",
  emailVerified: true,
  role: "user" as const,
};

const CELLAR_ID = "22222222-2222-4222-8222-222222222222";
const WINE_ID = "33333333-3333-4333-8333-333333333333";

const cellar = {
  id: CELLAR_ID,
  name: "Reds",
  privacy: "FRIENDS" as const,
  createdById: viewer.id,
  coOwnerIds: [] as string[],
  itemCount: 1,
  itemCounts: {
    total: 1,
    byType: { WINE: 1, BEER: 0, SPIRIT: 0, COFFEE: 0, SAKE: 0, TEA: 0 },
  },
  placeId: null as string | null,
  createdAt: "2026-09-09T00:00:00.000Z",
  updatedAt: "2026-09-09T00:00:00.000Z",
};

const PLACE_ID = "44444444-4444-4444-8444-444444444444";

const cellarItem = {
  id: "44444444-4444-4444-8444-444444444444",
  cellarId: CELLAR_ID,
  createdBy: viewer.id,
  item: { type: "WINE" as const, id: WINE_ID },
  openAt: null,
  emptyAt: null,
  percentageRemaining: 100,
  displayImageId: null,
  sourceType: "manual" as const,
  sourcePlaceId: null,
  sourceMenuItemId: null,
  distance: null,
  createdAt: "2026-09-09T00:00:00.000Z",
  updatedAt: "2026-09-09T00:00:00.000Z",
  packagedOn: null,
  acquiredOn: "2026-03-12",
  drinkFrom: null,
  drinkUntil: "2036-12-31",
  priceAmount: 58,
  priceCurrency: "EUR",
  location: "Rack B, row 3",
};

const checkIn = {
  id: "55555555-5555-4555-8555-555555555555",
  userId: viewer.id,
  cellarItemId: cellarItem.id,
  createdAt: "2026-09-09T00:00:00.000Z",
  updatedAt: "2026-09-09T00:00:00.000Z",
};

/** What `CheckInActor.log` answers for `rows` written from the bottle. */
const logged = (rows: readonly { id: string; userId: string }[]) => ({
  entry: {
    id: rows[0]?.id ?? checkIn.id,
    userId: rows[0]?.userId ?? viewer.id,
    createdById: viewer.id,
    item: { type: "WINE" as const, id: WINE_ID },
    score: null,
    note: null,
    tags: [],
    placeId: null,
    photoFileId: null,
    companionIds: rows.slice(1).map((row) => row.userId),
    fromCellar: true,
    createdAt: checkIn.createdAt,
    updatedAt: checkIn.updatedAt,
  },
  rows,
  cellarItemId: cellarItem.id,
});

const wine = {
  id: WINE_ID,
  type: "WINE" as const,
  name: "Test Wine",
  description: null,
  createdAt: "2026-09-09T00:00:00.000Z",
  updatedAt: "2026-09-09T00:00:00.000Z",
  createdById: viewer.id,
  barcodeCode: null,
  country: "France",
  vintage: "2020-01-01",
  variety: "Pinot Noir",
  region: "Burgundy",
  style: "RED",
  alcoholContentPercentage: 13.5,
};

const cellarSidecar = () =>
  stubSidecar({
    "CellarActor.get": () => cellar,
    "CellarActor.items": (_actorId, _ctx, args) =>
      offsetPage([cellarItem], (args as CellarItemsArgs).page),
    "CellarActor.checkIns": (_actorId, _ctx, page) =>
      offsetPage([checkIn], page as PageArgs),
    "ItemActor.get": () => wine,
  });

describe("Query.cellar (B1)", () => {
  it("names the cellar id as the actor id and passes ctx first", async () => {
    const { invoke, calls } = cellarSidecar();
    const result = await run(
      `{ cellar(id: "${CELLAR_ID}") {
           __typename
           ... on Cellar { id name privacy createdById coOwnerIds itemCount }
         } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.cellar).toEqual({
      __typename: "Cellar",
      id: CELLAR_ID,
      name: "Reds",
      privacy: "FRIENDS",
      createdById: viewer.id,
      coOwnerIds: [],
      itemCount: 1,
    });
    expect(calls[0]).toMatchObject({
      actorType: "CellarActor",
      actorId: CELLAR_ID,
      method: "get",
    });
    expect(calls[0]?.args[0]).toEqual({
      viewerId: viewer.id,
      kind: "user",
      requestId: "req-test",
    });
  });

  it("puts a NotFoundError on the result union, not in `errors` (§8.3)", async () => {
    const { invoke } = stubSidecar({
      "CellarActor.get": () => {
        throw new NotFoundError("CellarActor(x) has no row");
      },
    });
    const result = await run(
      `{ cellar(id: "${CELLAR_ID}") {
           __typename ... on ActorError { code message }
         } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.cellar).toEqual({
      __typename: "NotFoundError",
      code: "NOT_FOUND",
      message: "That cellar doesn't exist, or it isn't shared with you.",
    });
  });
});

describe("Cellar.items / Cellar.checkIns (§1.5)", () => {
  it("pages from the owner and resolves items through the DataLoader", async () => {
    const { invoke, calls } = cellarSidecar();
    const result = await run(
      `{ cellar(id: "${CELLAR_ID}") { ... on Cellar {
           items(first: 10, sort: PERCENTAGE_ASC) {
             totalCount
             pageInfo { hasNextPage }
             edges { cursor node {
               id percentageRemaining sourceType distance
               item { __typename id name ... on Wine { variety } }
             } }
           }
           checkIns(first: 10) { totalCount edges { node { id userId } } }
         } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    const data = result.data?.cellar as {
      items: { edges: { node: Record<string, unknown> }[]; totalCount: number };
      checkIns: { totalCount: number };
    };
    expect(data.items.totalCount).toBe(1);
    expect(data.items.edges[0]?.node).toMatchObject({
      id: cellarItem.id,
      percentageRemaining: 100,
      sourceType: "manual",
      distance: null,
      item: { __typename: "Wine", id: WINE_ID, variety: "Pinot Noir" },
    });
    expect(data.checkIns.totalCount).toBe(1);

    // The `Item` loader is addressed by `wine:<uuid>`, not by a raw uuid.
    expect(
      calls.filter((call) => call.actorType === "ItemActor"),
    ).toMatchObject([
      { actorId: itemActorId(cellarItem.item), method: "card" },
    ]);
    // `sort` reaches the actor; paging is normalised into `PageArgs`.
    expect(calls.find((call) => call.method === "items")?.args[1]).toEqual({
      page: { first: 10, after: null },
      sort: "PERCENTAGE_ASC",
      semanticQuery: null,
      // G2: no filter asked for is still a filter — ACTIVE is the default.
      types: null,
      status: "ACTIVE",
    });
  });

  it("forwards a semanticQuery and refuses backward paging", async () => {
    const { invoke, calls } = cellarSidecar();
    const ok = await run(
      `{ cellar(id: "${CELLAR_ID}") { ... on Cellar {
           items(first: 5, semanticQuery: "something oaky") { edges { cursor } }
         } } }`,
      testContext(invoke, viewer),
    );
    expect(ok.errors).toBeUndefined();
    expect(
      calls.find((call) => call.method === "items")?.args[1],
    ).toMatchObject({ semanticQuery: "something oaky" });

    const backward = await run(
      `{ cellar(id: "${CELLAR_ID}") { ... on Cellar {
           checkIns(last: 5) { edges { cursor } }
         } } }`,
      testContext(invoke, viewer),
    );
    expect(backward.errors?.[0]?.message).toMatch(/backward pagination/);
  });
});

describe("cellar mutations (§8.3)", () => {
  it("createCellar mints the actor id and sends only the fields given", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.create": (actorId, _ctx, input) => ({
        ...cellar,
        id: actorId,
        ...(input as Record<string, unknown>),
        coOwnerIds: [],
        itemCount: 0,
      }),
    });
    const result = await run(
      `mutation { createCellar(input: { name: "Reds" }) {
         __typename ... on Cellar { name itemCount }
       } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.createCellar).toEqual({
      __typename: "Cellar",
      name: "Reds",
      itemCount: 0,
    });
    // A fresh uuid, not a client-supplied one.
    expect(calls[0]?.actorId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    // `privacy`/`coOwnerIds` were absent, so they are absent on the wire too —
    // the actor distinguishes "leave it" from "clear it".
    expect(calls[0]?.args[1]).toEqual({ name: "Reds" });
  });

  it("updateCellar omits an absent coOwnerIds and forwards an empty one", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.update": () => cellar,
    });
    await run(
      `mutation { updateCellar(cellarId: "${CELLAR_ID}", input: { name: "R" }) {
         __typename } }`,
      testContext(invoke, viewer),
    );
    expect(calls[0]?.args[1]).toEqual({ name: "R" });

    await run(
      `mutation { updateCellar(cellarId: "${CELLAR_ID}", input: { coOwnerIds: [] }) {
         __typename } }`,
      testContext(invoke, viewer),
    );
    expect(calls[1]?.args[1]).toEqual({ coOwnerIds: [] });
  });

  it("restoreCellar and leaveCellar are one actor call each; a refusal comes back typed", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.restore": () => cellar,
      "CellarActor.leave": () => {
        throw new ForbiddenError("not yours to leave");
      },
    });
    const result = await run(
      `mutation {
         restoreCellar(cellarId: "${CELLAR_ID}") { ... on Cellar { id } }
         leaveCellar(cellarId: "${CELLAR_ID}") { __typename }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.data).toEqual({
      restoreCellar: { id: CELLAR_ID },
      leaveCellar: { __typename: "ForbiddenError" },
    });
    expect(calls.map((call) => call.actorId)).toEqual([CELLAR_ID, CELLAR_ID]);
  });

  it("H5-186: Cellar.place reads the place id; null when there is none", async () => {
    const { invoke } = stubSidecar({
      "CellarActor.get": () => ({ ...cellar, placeId: PLACE_ID }),
    });
    const result = await run(
      `{ cellar(id: "${CELLAR_ID}") { ... on Cellar { place { id } } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(JSON.stringify(result.data)).toContain(
      `"place":{"id":"${PLACE_ID}"}`,
    );

    const none = stubSidecar({ "CellarActor.get": () => cellar });
    const empty = await run(
      `{ cellar(id: "${CELLAR_ID}") { ... on Cellar { place { id } } } }`,
      testContext(none.invoke, viewer),
    );
    expect(JSON.stringify(empty.data)).toContain(`"place":null`);
  });

  it("H5-186: placeId goes through create and update; null clears it, absent leaves it", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.create": () => cellar,
      "CellarActor.update": () => cellar,
    });
    await run(
      `mutation { createCellar(input: { name: "R", placeId: "${PLACE_ID}" }) { __typename } }`,
      testContext(invoke, viewer),
    );
    expect(calls[0]?.args[1]).toEqual({ name: "R", placeId: PLACE_ID });
    await run(
      `mutation { updateCellar(cellarId: "${CELLAR_ID}", input: { placeId: "${PLACE_ID}" }) { __typename } }`,
      testContext(invoke, viewer),
    );
    expect(calls[1]?.args[1]).toEqual({ placeId: PLACE_ID });
    await run(
      `mutation { updateCellar(cellarId: "${CELLAR_ID}", input: { placeId: null }) { __typename } }`,
      testContext(invoke, viewer),
    );
    expect(calls[2]?.args[1]).toEqual({ placeId: null });
  });

  it("H5-186: a non-owner's place write comes back as the actor's ForbiddenError, typed", async () => {
    const { invoke } = stubSidecar({
      "CellarActor.update": () => {
        throw new ForbiddenError("only an owner can change a cellar");
      },
    });
    const result = await run(
      `mutation { updateCellar(cellarId: "${CELLAR_ID}", input: { placeId: "${PLACE_ID}" }) {
         __typename } }`,
      testContext(invoke, viewer),
    );
    expect(result.data?.updateCellar).toEqual({ __typename: "ForbiddenError" });
  });

  it("addItemToCellar collapses the polymorphic FK into an ItemRef", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.addItem": () => cellarItem,
      "ItemActor.get": () => wine,
    });
    const result = await run(
      `mutation { addItemToCellar(
           cellarId: "${CELLAR_ID}",
           input: { item: { type: WINE, id: "${WINE_ID}" }, percentageRemaining: 80 }
         ) { __typename ... on CellarItem { id item { id } } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(calls[0]?.args[1]).toMatchObject({
      item: { type: "WINE", id: WINE_ID },
      percentageRemaining: 80,
    });
  });

  it("bulkCheckIn returns a connection, and surfaces ForbiddenError typed", async () => {
    // X02: `bulkCheckIn` is `CheckInActor.log` with the ids as companions.
    const { invoke, calls } = stubSidecar({
      "CheckInActor.log": (_actorId, _ctx, input) =>
        logged(
          ((input as { companionIds: string[] }).companionIds ?? []).map(
            (userId, index) => ({ id: `id-${index}`, userId }),
          ),
        ),
    });
    const result = await run(
      `mutation { bulkCheckIn(
           cellarId: "${CELLAR_ID}",
           cellarItemId: "${cellarItem.id}",
           userIds: ["${viewer.id}", "friend"]
         ) { __typename ... on BulkCheckInPayload {
               cellarItemId
               checkIns(first: 10) { totalCount edges { node { userId } } }
             } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.bulkCheckIn).toEqual({
      __typename: "BulkCheckInPayload",
      cellarItemId: cellarItem.id,
      checkIns: {
        totalCount: 2,
        edges: [
          { node: { userId: viewer.id } },
          { node: { userId: "friend" } },
        ],
      },
    });
    expect(calls[0]?.args.slice(1)).toEqual([
      {
        bottle: { cellarId: CELLAR_ID, cellarItemId: cellarItem.id },
        companionIds: [viewer.id, "friend"],
        includeSelf: false,
      },
    ]);

    const denied = stubSidecar({
      "CheckInActor.log": () => {
        throw new ForbiddenError(
          "cannot check in on behalf of x: not a friend",
        );
      },
    });
    const refusal = await run(
      `mutation { bulkCheckIn(
           cellarId: "${CELLAR_ID}", cellarItemId: "${cellarItem.id}",
           userIds: ["x"]
         ) { __typename ... on ActorError { code } } }`,
      testContext(denied.invoke, viewer),
    );
    expect(refusal.data?.bulkCheckIn).toEqual({
      __typename: "ForbiddenError",
      code: "FORBIDDEN",
    });
  });

  it("restoreCellarItem sends the bottle back with its own id and createdAt (F-79)", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.restoreItem": () => cellarItem,
      "ItemActor.get": () => wine,
    });
    const result = await run(
      `mutation {
         restoreCellarItem(cellarId: "${CELLAR_ID}", cellarItemId: "${cellarItem.id}",
           createdAt: "2026-11-01T10:00:00.000Z",
           input: { item: { type: WINE, id: "${WINE_ID}" }, percentageRemaining: 40, location: "Rack A" }) {
           __typename
         }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(calls.map((call) => [call.actorId, call.method])).toEqual([
      [CELLAR_ID, "restoreItem"],
    ]);
    expect(calls[0]?.args[1]).toMatchObject({
      item: { type: "WINE", id: WINE_ID },
      cellarItemId: cellarItem.id,
      createdAt: "2026-11-01T10:00:00.000Z",
      percentageRemaining: 40,
      location: "Rack A",
    });
  });

  it("every other command maps onto exactly one actor method", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.delete": () => ({ id: CELLAR_ID }),
      "CellarActor.removeItem": () => ({ id: cellarItem.id }),
      "CellarActor.updateItem": () => cellarItem,
      "CellarActor.setItemPercentage": () => cellarItem,
      "CellarActor.openItem": () => cellarItem,
      "CellarActor.emptyItem": () => cellarItem,
      "CheckInActor.log": () => logged([{ id: checkIn.id, userId: viewer.id }]),
      "ItemActor.get": () => wine,
    });
    const result = await run(
      `mutation {
         deleteCellar(cellarId: "${CELLAR_ID}") { __typename }
         removeItemFromCellar(cellarId: "${CELLAR_ID}", cellarItemId: "${cellarItem.id}") { __typename }
         updateCellarItem(cellarId: "${CELLAR_ID}", cellarItemId: "${cellarItem.id}", input: { openAt: null }) { __typename }
         setCellarItemPercentage(cellarId: "${CELLAR_ID}", cellarItemId: "${cellarItem.id}", percentageRemaining: 25) { __typename }
         openCellarItem(cellarId: "${CELLAR_ID}", cellarItemId: "${cellarItem.id}") { __typename }
         emptyCellarItem(cellarId: "${CELLAR_ID}", cellarItemId: "${cellarItem.id}") { __typename }
         checkIn(cellarId: "${CELLAR_ID}", cellarItemId: "${cellarItem.id}") { __typename }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(calls.map((call) => call.method)).toEqual([
      "delete",
      "removeItem",
      "updateItem",
      "setItemPercentage",
      "openItem",
      "emptyItem",
      "log",
    ]);
    // An explicitly-null `openAt` means "clear it" and must survive the trip.
    expect(calls[2]?.args[2]).toEqual({ openAt: null });
    // X02: the bottle check-in is a log poured from that bottle.
    expect(calls[6]?.args).toEqual([
      { viewerId: viewer.id, kind: "user", requestId: "req-test" },
      { bottle: { cellarId: CELLAR_ID, cellarItemId: cellarItem.id } },
    ]);
  });

  it("VC-3: setCellarItemPercentage hands on the expected level and openAt, and its conflict", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.setItemPercentage": () => {
        throw new ConflictError("moved", "LEVEL_CHANGED");
      },
    });
    const send = (args: string) =>
      run(
        `mutation { setCellarItemPercentage(cellarId: "${CELLAR_ID}", cellarItemId: "${cellarItem.id}", percentageRemaining: 80${args}) {
           __typename ... on ConflictError { reason } } }`,
        testContext(invoke, viewer),
      );
    const conflict = await send(
      ', expectedPercentage: 100, openAt: "2026-10-08T19:30:00.000Z"',
    );
    expect(conflict.data).toEqual({
      setCellarItemPercentage: {
        __typename: "ConflictError",
        reason: "LEVEL_CHANGED",
      },
    });
    await send(", expectedPercentage: 0, openAt: null");
    await send("");
    expect(calls.map((call) => call.args.slice(2))).toEqual([
      [80, { expected: 100, openAt: "2026-10-08T19:30:00.000Z" }],
      [80, { expected: 0, openAt: null }],
      // The released client names neither.
      [80, {}],
    ]);
  });
});

describe("ux-c L02: a bottle's dates, price and place", () => {
  it("updateCellarItem passes each field through, null meaning clear", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.updateItem": () => cellarItem,
    });
    const result = await run(
      `mutation {
         updateCellarItem(cellarId: "${CELLAR_ID}", cellarItemId: "${cellarItem.id}", input: {
           acquiredOn: "2026-03-12", drinkUntil: "2036-12-31",
           priceAmount: 58, priceCurrency: "EUR", location: null
         }) {
           __typename
           ... on CellarItem { acquiredOn drinkUntil priceAmount priceCurrency location packagedOn }
         }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(calls[0]?.args[2]).toEqual({
      acquiredOn: "2026-03-12",
      drinkUntil: "2036-12-31",
      priceAmount: 58,
      priceCurrency: "EUR",
      location: null,
    });
    expect(result.data?.updateCellarItem).toEqual({
      __typename: "CellarItem",
      acquiredOn: "2026-03-12",
      drinkUntil: "2036-12-31",
      priceAmount: 58,
      priceCurrency: "EUR",
      location: "Rack B, row 3",
      packagedOn: null,
    });
  });

  it("refuses a malformed date before it reaches the actor", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.updateItem": () => cellarItem,
    });
    const result = await run(
      `mutation {
         updateCellarItem(cellarId: "${CELLAR_ID}", cellarItemId: "${cellarItem.id}", input: { packagedOn: "last week" }) { __typename }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors?.length).toBeGreaterThan(0);
    expect(calls).toEqual([]);
  });

  it("addItemToCellar carries them on the new bottle", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.addItem": () => cellarItem,
      "ItemActor.get": () => wine,
    });
    const result = await run(
      `mutation {
         addItemToCellar(cellarId: "${CELLAR_ID}", input: {
           item: { type: WINE, id: "${WINE_ID}" }, acquiredOn: "2026-03-12", location: "Rack B"
         }) { __typename }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(calls[0]?.args[1]).toMatchObject({
      acquiredOn: "2026-03-12",
      location: "Rack B",
      packagedOn: null,
    });
  });
});

describe("UI parity wave A: counts, filters, stats", () => {
  it("G1: itemCounts exposes the actor's non-empty per-type counts", async () => {
    const { invoke } = cellarSidecar();
    const result = await run(
      `{ cellar(id: "${CELLAR_ID}") { ... on Cellar {
           itemCount
           itemCounts { total wine beer spirit coffee sake tea }
         } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.cellar).toEqual({
      itemCount: 1,
      itemCounts: {
        total: 1,
        wine: 1,
        beer: 0,
        spirit: 0,
        coffee: 0,
        sake: 0,
        tea: 0,
      },
    });
  });

  it("CEL-26: the Activity sort, ACTIVITY_DESC, reaches the actor", async () => {
    const { invoke, calls } = cellarSidecar();
    const result = await run(
      `{ cellar(id: "${CELLAR_ID}") { ... on Cellar {
           items(first: 5, sort: ACTIVITY_DESC) { totalCount }
         } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(
      calls.find((call) => call.method === "items")?.args[1],
    ).toMatchObject({ sort: "ACTIVITY_DESC" });
  });

  it("G2/G3: types, status and NAME_ASC reach the actor as given", async () => {
    const { invoke, calls } = cellarSidecar();
    const result = await run(
      `{ cellar(id: "${CELLAR_ID}") { ... on Cellar {
           items(first: 5, types: [WINE, TEA], status: ALL, sort: NAME_ASC) {
             totalCount
           }
         } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(calls.find((call) => call.method === "items")?.args[1]).toEqual({
      page: { first: 5, after: null },
      sort: "NAME_ASC",
      semanticQuery: null,
      types: ["WINE", "TEA"],
      status: "ALL",
    });
  });

  it("G2: an explicit null status is the default, not 'no filter'", async () => {
    const { invoke, calls } = cellarSidecar();
    const result = await run(
      `{ cellar(id: "${CELLAR_ID}") { ... on Cellar {
           items(first: 5, status: null) { totalCount }
         } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(
      calls.find((call) => call.method === "items")?.args[1],
    ).toMatchObject({ status: "ACTIVE" });
  });

  it("a cellar you may not see leaks no counts and resolves no profile", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.get": () => {
        throw new NotFoundError("CellarActor(x) has no row");
      },
      "UserActor.getProfile": () => {
        throw new Error("must not be called");
      },
    });
    const result = await run(
      `{ cellar(id: "${CELLAR_ID}") {
           __typename
           ... on Cellar {
             itemCounts { total }
             createdBy { id }
             coOwners(first: 5) { edges { node { id } } }
           }
         } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.cellar).toEqual({ __typename: "NotFoundError" });
    expect(calls.map((call) => `${call.actorType}.${call.method}`)).toEqual([
      "CellarActor.get",
    ]);
  });

  it("G36: me.collectionStats is one call to the viewer's own collection actor", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarsCollectionActor.stats": () => ({
        cellarCount: 2,
        itemCounts: {
          total: 3,
          byType: { WINE: 2, BEER: 1, SPIRIT: 0, COFFEE: 0, SAKE: 0, TEA: 0 },
        },
      }),
    });
    const result = await run(
      `{ me { collectionStats { cellarCount itemCounts { total wine beer } } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.me).toEqual({
      collectionStats: {
        cellarCount: 2,
        itemCounts: { total: 3, wine: 2, beer: 1 },
      },
    });
    expect(calls).toMatchObject([
      {
        actorType: "CellarsCollectionActor",
        actorId: viewer.id,
        method: "stats",
      },
    ]);
  });

  it("X12: me.bottleSearch is one call to the viewer's own collection actor", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarsCollectionActor.findBottles": () => ({
        hits: [
          {
            cellarItemId: "ci-1",
            cellarId: "c-1",
            cellarName: "Bar Cart",
            item: { type: "SPIRIT", id: "s-1" },
            itemName: "Lagavulin 16",
            bottleCount: 2,
          },
        ],
        totalCount: 4,
      }),
    });
    const result = await run(
      `{ me { bottleSearch(term: "lagavulin", limit: 3, first: 3) {
           totalCount edges { node { cellarItemId cellarId cellarName bottleCount } }
         } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.me).toEqual({
      bottleSearch: {
        totalCount: 4,
        edges: [
          {
            node: {
              cellarItemId: "ci-1",
              cellarId: "c-1",
              cellarName: "Bar Cart",
              bottleCount: 2,
            },
          },
        ],
      },
    });
    expect(calls).toMatchObject([
      {
        actorType: "CellarsCollectionActor",
        actorId: viewer.id,
        method: "findBottles",
      },
    ]);
    expect(calls[0]?.args.at(-1)).toEqual({ term: "lagavulin", limit: 3 });
  });

  it("G36: an anonymous viewer has no `me`, so no stats call", async () => {
    const { invoke, calls } = stubSidecar({});
    const result = await run(
      `{ me { collectionStats { cellarCount } } }`,
      testContext(invoke, null),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.me).toBeNull();
    expect(calls).toEqual([]);
  });
});

describe("SV-B MC-move: updateCellarItem(input: { cellarId })", () => {
  const DEST = "55555555-5555-4555-8555-555555555555";

  it("passes the destination to the source cellar's actor, which does the move", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.updateItem": () => ({
        ...cellarItem,
        cellarId: DEST,
        location: null,
      }),
    });
    const result = await run(
      `mutation {
         updateCellarItem(cellarId: "${CELLAR_ID}", cellarItemId: "${cellarItem.id}", input: { cellarId: "${DEST}" }) {
           __typename
           ... on CellarItem { cellarId location }
         }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(calls[0]?.actorId).toBe(CELLAR_ID);
    expect(calls[0]?.args[2]).toEqual({ cellarId: DEST });
    expect(result.data?.updateCellarItem).toEqual({
      __typename: "CellarItem",
      cellarId: DEST,
      location: null,
    });
  });

  it("DESK-3: tells the cellar it went into before answering; a failure there costs nothing", async () => {
    const mutation = `mutation {
         updateCellarItem(cellarId: "${CELLAR_ID}", cellarItemId: "${cellarItem.id}", input: { cellarId: "${DEST}" }) {
           __typename
         }
       }`;
    for (const bottleMovedIn of [
      () => null,
      () => {
        throw new Error("sidecar down");
      },
    ]) {
      const { invoke, calls } = stubSidecar({
        "CellarActor.updateItem": () => ({ ...cellarItem, cellarId: DEST }),
        "CellarActor.bottleMovedIn": bottleMovedIn,
      });
      const result = await run(mutation, testContext(invoke, viewer));
      expect(calls.map((call) => [call.actorId, call.method])).toEqual([
        [CELLAR_ID, "updateItem"],
        [DEST, "bottleMovedIn"],
      ]);
      expect(result.errors).toBeUndefined();
      expect(result.data?.updateCellarItem).toEqual({
        __typename: "CellarItem",
      });
    }
  });

  it("null is no move: the key is not sent", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.updateItem": () => cellarItem,
    });
    const result = await run(
      `mutation {
         updateCellarItem(cellarId: "${CELLAR_ID}", cellarItemId: "${cellarItem.id}", input: { cellarId: null, percentageRemaining: 50 }) { __typename }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(calls[0]?.args[2]).toEqual({ percentageRemaining: 50 });
  });

  it("a destination the viewer cannot write comes back as the actor's NotFound", async () => {
    const { invoke } = stubSidecar({
      "CellarActor.updateItem": () => {
        throw new NotFoundError(`CellarActor(${DEST}) has no row`);
      },
    });
    const result = await run(
      `mutation {
         updateCellarItem(cellarId: "${CELLAR_ID}", cellarItemId: "${cellarItem.id}", input: { cellarId: "${DEST}" }) {
           __typename
           ... on NotFoundError { message }
         }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.updateCellarItem).toMatchObject({
      __typename: "NotFoundError",
    });
  });
});

describe("Cellar.itemGroups(offset:) (perf-1202 C4)", () => {
  const groupsSidecar = () =>
    stubSidecar({
      "CellarActor.get": () => cellar,
      "CellarActor.itemGroups": (_actorId, _ctx, args) => ({
        ...offsetPage([] as never[], (args as { page: PageArgs }).page),
        bottleCount: 0,
        meaning: "NOT_ASKED",
      }),
    });

  it("forwards offset to the actor's page", async () => {
    const { invoke, calls } = groupsSidecar();
    const result = await run(
      `{ cellar(id: "${CELLAR_ID}") { ... on Cellar {
           itemGroups(first: 25, offset: 50) { totalCount }
         } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    const call = calls.find((one) => one.method === "itemGroups");
    const sent = call?.args.at(-1) as { page: PageArgs } | undefined;
    expect(sent?.page).toEqual({
      first: 25,
      after: null,
      offset: 50,
    });
  });

  it("refuses offset with after before the actor is asked", async () => {
    const { invoke, calls } = groupsSidecar();
    const result = await run(
      `{ cellar(id: "${CELLAR_ID}") { ... on Cellar {
           itemGroups(first: 25, offset: 50, after: "offset:3") { totalCount }
         } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors?.[0]?.message).toMatch(/offset and after/);
    expect(calls.filter((one) => one.method === "itemGroups")).toEqual([]);
  });
});

describe("CellarItemGroup's bottle facts (CELLAR-9, CELLAR-10)", () => {
  it("lists them in bottleIds order, null where the actor gives a friend null", async () => {
    const second = {
      ...cellarItem,
      id: "77777777-7777-4777-8777-777777777777",
      percentageRemaining: 40,
      openAt: "2026-12-01T00:00:00.000Z",
      drinkUntil: null,
      location: null,
    };
    const group = {
      lead: cellarItem,
      bottles: [cellarItem, second],
      bottleIds: [cellarItem.id, second.id],
      count: 2,
      openCount: 1,
      match: null,
    };
    const { invoke } = stubSidecar({
      "CellarActor.get": () => cellar,
      "CellarActor.itemGroups": (_actorId, _ctx, args) => ({
        ...offsetPage([group], (args as { page: PageArgs }).page),
        bottleCount: 2,
        meaning: "NOT_ASKED",
      }),
    });
    const result = await run(
      `{ cellar(id: "${CELLAR_ID}") { ... on Cellar {
           itemGroups(first: 25) { edges { node {
             bottleIds bottleLocations bottleDrinkUntil bottlePercentages
             bottleOpenAt
           } } }
         } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data).toMatchObject({
      cellar: {
        itemGroups: {
          edges: [
            {
              node: {
                bottleIds: [cellarItem.id, second.id],
                bottleLocations: ["Rack B, row 3", null],
                bottleDrinkUntil: ["2036-12-31", null],
                bottlePercentages: [100, 40],
                bottleOpenAt: [null, "2026-12-01T00:00:00.000Z"],
              },
            },
          ],
        },
      },
    });
  });
});

describe("CellarItem.ownerScore (F-126, Q-23)", () => {
  const OWNER = "66666666-6666-4666-8666-666666666666";
  const friendsCellar = { ...cellar, createdById: OWNER };
  const second = { ...cellarItem, id: "77777777-7777-4777-8777-777777777777" };
  const review = (userId: string, score: number) => ({
    id: "88888888-8888-4888-8888-888888888888",
    itemId: WINE_ID,
    itemType: "WINE",
    userId,
    score,
    text: null,
    createdAt: cellar.createdAt,
    updatedAt: cellar.updatedAt,
  });
  const DOC = `{ cellar(id: "${CELLAR_ID}") { ... on Cellar {
      items(first: 10) { edges { node { id ownerScore } } } } } }`;
  const scores = (data: unknown) =>
    (
      data as {
        cellar: { items: { edges: { node: { ownerScore: number | null } }[] } };
      }
    ).cellar.items.edges.map((edge) => edge.node.ownerScore);

  it("is the cellar creator's score, never the viewer's, read once per item", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.get": () => friendsCellar,
      "CellarActor.items": (_actorId, _ctx, args) =>
        offsetPage([cellarItem, second], (args as CellarItemsArgs).page),
      "ItemActor.get": () => wine,
      // The viewer rated it 2; the owner 4.5. Only the owner's may show.
      "ItemActor.reviewBy": (_actorId, _ctx, userId) =>
        userId === OWNER ? review(OWNER, 4.5) : review(String(userId), 2),
    });
    const result = await run(DOC, testContext(invoke, viewer));
    expect(result.errors).toBeUndefined();
    expect(scores(result.data)).toEqual([4.5, 4.5]);
    const reads = calls.filter((call) => call.method === "reviewBy");
    expect(reads).toHaveLength(1);
    expect(reads[0]).toMatchObject({
      actorType: "ItemActor",
      actorId: itemActorId({ type: "WINE", id: WINE_ID }),
    });
    expect(reads[0]?.args.at(-1)).toBe(OWNER);
  });

  it("is null when the owner has not rated it", async () => {
    const { invoke } = stubSidecar({
      "CellarActor.get": () => friendsCellar,
      "CellarActor.items": (_actorId, _ctx, args) =>
        offsetPage([cellarItem], (args as CellarItemsArgs).page),
      "ItemActor.get": () => wine,
      "ItemActor.reviewBy": () => null,
    });
    const result = await run(DOC, testContext(invoke, viewer));
    expect(result.errors).toBeUndefined();
    expect(scores(result.data)).toEqual([null]);
  });
});

describe("Cellar.openCount (H5-181)", () => {
  it("is the actor's count, read from the cellar itself with no dashboard call", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.get": () => ({ ...cellar, openCount: 3 }),
    });
    const result = await run(
      `{ cellar(id: "${CELLAR_ID}") { ... on Cellar { openCount } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.cellar).toEqual({ openCount: 3 });
    expect(calls.filter((call) => call.method === "dashboard")).toEqual([]);
  });

  it("a cellar the viewer cannot see carries no count", async () => {
    const { invoke } = stubSidecar({
      "CellarActor.get": () => {
        throw new NotFoundError(`CellarActor(${CELLAR_ID}) has no row`);
      },
    });
    const result = await run(
      `{ cellar(id: "${CELLAR_ID}") { __typename ... on Cellar { openCount } } }`,
      testContext(invoke, viewer),
    );
    expect(result.data?.cellar).not.toHaveProperty("openCount");
  });
});

describe("CellarItem.ownerReview (H5-162)", () => {
  const OWNER = "66666666-6666-4666-8666-666666666666";
  const HIDDEN = "99999999-9999-4999-8999-999999999999";
  const friendsCellar = { ...cellar, createdById: OWNER };
  const review = (userId: string, score: number, text: string) => ({
    id: "88888888-8888-4888-8888-888888888888",
    itemId: WINE_ID,
    itemType: "WINE",
    userId,
    score,
    // `text` is a json column; it crosses as JSON (`ItemReviewType`).
    text: JSON.stringify(text),
    createdAt: cellar.createdAt,
    updatedAt: cellar.updatedAt,
  });
  const DOC = `{ cellar(id: "${CELLAR_ID}") { ... on Cellar {
      items(first: 10) { edges { node { id ownerReview { score text } } } } } } }`;
  const reviews = (data: unknown) =>
    (
      data as {
        cellar: {
          items: {
            edges: {
              node: { ownerReview: { score: number; text: string } | null };
            }[];
          };
        };
      }
    ).cellar.items.edges.map((edge) => edge.node.ownerReview);

  it("is the cellar creator's review, never the viewer's", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.get": () => friendsCellar,
      "CellarActor.items": (_actorId, _ctx, args) =>
        offsetPage([cellarItem], (args as CellarItemsArgs).page),
      "ItemActor.get": () => wine,
      "ItemActor.reviewBy": (_actorId, _ctx, userId) =>
        userId === OWNER
          ? review(OWNER, 4.5, "the owner's note")
          : review(String(userId), 2, "the viewer's note"),
    });
    const result = await run(DOC, testContext(invoke, viewer));
    expect(result.errors).toBeUndefined();
    expect(reviews(result.data)).toEqual([
      { score: 4.5, text: "the owner's note" },
    ]);
    const reads = calls.filter((call) => call.method === "reviewBy");
    expect(reads.map((read) => read.args.at(-1))).toEqual([OWNER]);
  });

  it("reads no review when the bottle's cellar refuses the viewer", async () => {
    const { invoke, calls } = stubSidecar({
      // The bottle names a cellar the viewer cannot see: its owner is never
      // learned, so no review is read on anyone's behalf.
      "CellarActor.get": (actorId) => {
        if (actorId === HIDDEN) {
          throw new NotFoundError(`CellarActor(${HIDDEN}) has no row`);
        }
        return friendsCellar;
      },
      "CellarActor.items": (_actorId, _ctx, args) =>
        offsetPage(
          [{ ...cellarItem, cellarId: HIDDEN }],
          (args as CellarItemsArgs).page,
        ),
      "ItemActor.get": () => wine,
      "ItemActor.reviewBy": () => review(OWNER, 4.5, "must not leak"),
    });
    const result = await run(DOC, testContext(invoke, viewer));
    expect(reviews(result.data)).toEqual([null]);
    expect(calls.filter((call) => call.method === "reviewBy")).toEqual([]);
  });

  it("is null for an anonymous viewer, without a read", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.get": () => ({ ...friendsCellar, privacy: "PUBLIC" }),
      "CellarActor.items": (_actorId, _ctx, args) =>
        offsetPage([cellarItem], (args as CellarItemsArgs).page),
      "ItemActor.get": () => wine,
      "ItemActor.reviewBy": () => review(OWNER, 4.5, "must not leak"),
    });
    const result = await run(DOC, testContext(invoke, null));
    expect(reviews(result.data)).toEqual([null]);
    expect(calls.filter((call) => call.method === "reviewBy")).toEqual([]);
  });
});
