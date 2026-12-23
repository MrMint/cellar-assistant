/**
 * qa2 PR 2: what each batch mutation asks `BottleBatchJobActor` for, against a
 * stub sidecar, and what is refused before any actor runs.
 */
import type { BottleBatchDto } from "@cellar-assistant/contracts";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  notBuilt,
  ValidationError,
} from "@cellar-assistant/contracts";
import { execute, parse } from "graphql";
import { describe, expect, it } from "vitest";
import { stubSidecar, testContext } from "../testing.ts";
import { schema } from "./index.ts";

const viewer = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "test@test.com",
  emailVerified: true,
  role: "user" as const,
};
const CELLAR = "22222222-2222-4222-8222-222222222222";
const WINE = "33333333-3333-4333-8333-333333333333";
const BATCH = "44444444-4444-4444-8444-444444444444";
const DRAFT = "55555555-5555-4555-8555-555555555555";
const LOG = "66666666-6666-4666-8666-666666666666";

const batch: BottleBatchDto = {
  id: BATCH,
  kind: "bottle-batch",
  status: "COMPLETED",
  action: "MOVE",
  total: 2,
  processed: 2,
  attempts: 1,
  lastError: null,
  cancelRequested: false,
  createdBy: viewer.id,
  createdAt: "2026-12-22T10:00:00.000Z",
  updatedAt: "2026-12-22T10:00:01.000Z",
  startedAt: "2026-12-22T10:00:00.000Z",
  finishedAt: "2026-12-22T10:00:01.000Z",
  undoableUntil: "2026-12-23T10:00:01.000Z",
  bottlesTotal: 2,
  bottlesDone: 1,
  bottlesFailed: 1,
  bottlesSkipped: 0,
  bottlesUndone: 0,
  bottlesStayed: 0,
  drinksTotal: 0,
  drinksDone: 0,
  draftsMade: 0,
  draftsStayed: 0,
  draftsToFinish: 0,
  stayedDraftCellars: [],
  locationsCleared: 1,
  cellars: [{ cellarId: CELLAR, bottles: 1 }],
  checkInId: null,
};

const run = async (
  document: string,
  handlers: Parameters<typeof stubSidecar>[0] = {},
) => {
  const { invoke, calls } = stubSidecar({
    "BottleBatchJobActor.start": () => batch,
    "BottleBatchJobActor.collect": () => ({ ...batch, status: "COLLECTING" }),
    ...handlers,
  });
  const result = await execute({
    schema,
    document: parse(document),
    contextValue: testContext(invoke, viewer),
  });
  return { result, calls };
};

/** The one call a mutation made: its method, its batch, what it carried. */
const sent = async (field: string, input: string) => {
  const { result, calls } = await run(
    `mutation { ${field}(input: ${input}) {
       __typename ... on ActorError { message } } }`,
  );
  expect(result.errors).toBeUndefined();
  return {
    answer: result.data?.[field] as { __typename: string; message?: string },
    calls: calls.map(({ method, actorId, args }) => ({
      method,
      actorId,
      input: args[1],
    })),
  };
};

describe("sending a batch", () => {
  it.each([
    [
      "addBottles",
      `{ batchId: "${BATCH}", cellarId: "${CELLAR}", quantity: 6,
         item: { type: WINE, id: "${WINE}" }, location: "Rack 2" }`,
      {
        payload: {
          action: "ADD",
          targetCellarId: CELLAR,
          item: { type: "WINE", id: WINE },
          quantity: 6,
          bottle: expect.objectContaining({ location: "Rack 2" }),
        },
        call: { page: 0 },
      },
    ],
    [
      "moveBottles",
      `{ batchId: "${BATCH}", cellarId: "${CELLAR}", bottleIds: ["a", "b"] }`,
      {
        payload: { action: "MOVE", targetCellarId: CELLAR, location: null },
        call: { page: 0, ids: ["a", "b"] },
      },
    ],
    [
      "finishBottles",
      `{ batchId: "${BATCH}", bottleIds: ["a"], page: 3 }`,
      { payload: { action: "FINISH" }, call: { page: 3, ids: ["a"] } },
    ],
    [
      "putBackBottles",
      `{ batchId: "${BATCH}", bottleIds: ["a"] }`,
      { payload: { action: "PUT_BACK" }, call: { page: 0, ids: ["a"] } },
    ],
    [
      "confirmDrafts",
      `{ batchId: "${BATCH}", except: ["${DRAFT}"], expectedDrinks: 4,
         expectedBottles: 9 }`,
      {
        payload: {
          action: "CONFIRM_DRAFTS",
          only: null,
          except: [DRAFT],
          expectedDrinks: 4,
          expectedBottles: 9,
        },
        call: { page: 0 },
      },
    ],
    [
      "importBottles",
      `{ batchId: "${BATCH}", cellarId: "${CELLAR}",
         rows: [{ rowIndex: 0, quantity: 2, nonVintage: true }] }`,
      {
        payload: { action: "IMPORT", targetCellarId: CELLAR },
        call: {
          page: 0,
          rows: [
            {
              rowIndex: 0,
              itemId: null,
              itemType: null,
              name: null,
              maker: null,
              vintage: null,
              nonVintage: true,
              style: null,
              quantity: 2,
              askWhichOne: false,
            },
          ],
        },
      },
    ],
    [
      "setDrafts",
      `{ batchId: "${BATCH}", draftIds: ["${DRAFT}"],
         kind: { itemType: BEER, style: "ipa" } }`,
      {
        payload: {
          action: "SET_DRAFTS",
          pick: { kind: { itemType: "BEER", style: "ipa" } },
        },
        call: { page: 0, ids: [DRAFT] },
      },
    ],
    [
      "checkInNewDrink",
      `{ batchId: "${BATCH}", draftId: "${DRAFT}", checkInId: "${LOG}",
         fields: { name: "Fleurie" }, log: { score: 4 } }`,
      {
        payload: {
          action: "CHECK_IN_NEW",
          draftId: DRAFT,
          itemType: null,
          fields: { name: "Fleurie" },
          confirmedFields: null,
          vintageAnswer: null,
          checkInId: LOG,
          log: { score: 4 },
        },
        call: { page: 0 },
      },
    ],
  ])("%s starts the batch the client named", async (field, input, carried) => {
    const { answer, calls } = await sent(field, input);
    expect(answer.__typename).toBe("BottleBatch");
    expect(calls).toEqual([
      { method: "start", actorId: BATCH, input: carried },
    ]);
  });

  it.each([
    ["moveBottles", `cellarId: "${CELLAR}", bottleIds: ["a"]`],
    ["finishBottles", `bottleIds: ["a"]`],
    ["putBackBottles", `bottleIds: ["a"]`],
    ["importBottles", `cellarId: "${CELLAR}", rows: []`],
  ])("%s only stores a page that is not the last", async (field, rest) => {
    const { calls } = await sent(
      field,
      `{ batchId: "${BATCH}", page: 1, last: false, ${rest} }`,
    );
    expect(calls.map(({ method }) => method)).toEqual(["collect"]);
  });

  const ids = (count: number) =>
    JSON.stringify(Array.from({ length: count }, (_, i) => `id-${i}`));

  it.each([
    [
      "addBottles",
      `cellarId: "${CELLAR}", item: { type: WINE, id: "${WINE}" }, quantity: 100`,
      "quantity",
    ],
    ["finishBottles", `bottleIds: ${ids(1_001)}`, "bottleIds"],
    ["finishBottles", `bottleIds: ["a"], page: -1`, "page"],
    [
      "importBottles",
      `cellarId: "${CELLAR}", rows: [${"{ rowIndex: 0, quantity: 1 }, ".repeat(101)}]`,
      "rows",
    ],
    ["setDrafts", `draftIds: ["${DRAFT}"]`, "exactly one"],
    [
      "setDrafts",
      `draftIds: ["${DRAFT}"], cellarId: "${CELLAR}", year: { vintage: 2019 }`,
      "exactly one",
    ],
    [
      "checkInNewDrink",
      `draftId: "${DRAFT}", checkInId: "${LOG}",
       log: { item: { type: WINE, id: "${WINE}" } }`,
      "log",
    ],
  ])("%s refuses %s before any actor runs", async (field, rest, says) => {
    const { answer, calls } = await sent(
      field,
      `{ batchId: "${BATCH}", ${rest} }`,
    );
    expect(answer.__typename).toBe("ValidationError");
    expect(answer.message).toContain(says);
    expect(calls).toEqual([]);
  });

  const CHANGES = [
    ["stopBatch", `id: "${BATCH}"`, "cancel", undefined],
    ["undoBatch", `id: "${BATCH}"`, "undo", undefined],
    ["resumeBatch", `id: "${BATCH}"`, "resume", { retryFailed: false }],
    [
      "resumeBatch",
      `id: "${BATCH}", retryFailed: true`,
      "resume",
      { retryFailed: true },
    ],
    [
      "setBatchBottleCount",
      `batchId: "${BATCH}", quantity: 6`,
      "setBottleCount",
      { quantity: 6 },
    ],
  ] as const;

  it.each(CHANGES)(
    "%s(%s) asks the batch it names, and answers it as it stands",
    async (field, args, method, input) => {
      const stands = { ...batch, status: "STOPPED" as const };
      const { result, calls } = await run(
        `mutation { ${field}(${args}) {
           ... on BottleBatch { id status bottlesDone } } }`,
        { [`BottleBatchJobActor.${method}`]: () => stands },
      );
      expect(result.errors).toBeUndefined();
      expect(result.data?.[field]).toEqual({
        id: BATCH,
        status: "STOPPED",
        bottlesDone: 1,
      });
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ method, actorId: BATCH });
      expect(calls[0]?.args[1]).toEqual(input);
    },
  );

  it.each(CHANGES)(
    "%s(%s) answers each refusal as its own type, with its reason",
    async (field, args, method) => {
      for (const [error, type, reason] of [
        [new NotFoundError("no such batch"), "NotFoundError", null],
        [new ForbiddenError("sign in"), "ForbiddenError", null],
        [new ValidationError("no"), "ValidationError", null],
        [
          new ConflictError("runs", "BATCH_RUNNING"),
          "ConflictError",
          "BATCH_RUNNING",
        ],
        [
          new ConflictError("late", "BATCH_EXPIRED"),
          "ConflictError",
          "BATCH_EXPIRED",
        ],
        [
          new ConflictError("touched", "BATCH_TOUCHED"),
          "ConflictError",
          "BATCH_TOUCHED",
        ],
      ] as const) {
        const { result } = await run(
          `mutation { ${field}(${args}) {
             __typename ... on ActorError { reason } } }`,
          {
            [`BottleBatchJobActor.${method}`]: () => {
              throw error;
            },
          },
        );
        expect(result.errors).toBeUndefined();
        expect(result.data?.[field]).toEqual({ __typename: type, reason });
      }
    },
  );

  it.each([0, 100])(
    "setBatchBottleCount refuses %i before any actor runs",
    async (quantity) => {
      const { result, calls } = await run(
        `mutation { setBatchBottleCount(batchId: "${BATCH}", quantity: ${quantity}) {
           __typename } }`,
      );
      expect(result.data?.setBatchBottleCount).toEqual({
        __typename: "ValidationError",
      });
      expect(calls).toEqual([]);
    },
  );

  it("carries every detail of the bottles to add", async () => {
    const { calls } = await sent(
      "addBottles",
      `{ batchId: "${BATCH}", cellarId: "${CELLAR}", quantity: 1,
         item: { type: WINE, id: "${WINE}" }, location: "Rack",
         priceAmount: 12.5, priceCurrency: "EUR" }`,
    );
    expect(calls[0]?.input).toMatchObject({
      payload: {
        quantity: 1,
        bottle: { location: "Rack", priceAmount: 12.5, priceCurrency: "EUR" },
      },
    });
  });

  it("answers a method nobody has built yet as a typed refusal", async () => {
    const { result } = await run(
      `mutation { undoBatch(id: "${BATCH}") { __typename } }`,
      { "BottleBatchJobActor.undo": () => notBuilt("undo") },
    );
    expect(result.data?.undoBatch).toEqual({ __typename: "ConflictError" });
  });
});

describe("reading a batch", () => {
  const read = (id: string) => `{ bottleBatch(id: "${id}") { id status } }`;

  it("is null for one that is not yours", async () => {
    const { result } = await run(read(BATCH), {
      "BottleBatchJobActor.get": () => {
        throw new NotFoundError("no such batch");
      },
    });
    expect(result.errors).toBeUndefined();
    expect(result.data?.bottleBatch).toBeNull();
  });

  it("asks for ids and entries only when they are selected", async () => {
    const handlers = { "BottleBatchJobActor.get": () => batch };
    const { calls } = await run(read(BATCH), handlers);
    expect(calls.map(({ method }) => method)).toEqual(["get"]);
  });

  it("says every field as the job says it", async () => {
    const { result } = await run(
      `{ bottleBatch(id: "${BATCH}") {
           id action status createdAt finishedAt undoableUntil
           bottlesTotal bottlesDone bottlesFailed bottlesSkipped
           bottlesUndone bottlesStayed drinksTotal drinksDone draftsMade draftsStayed
           draftsToFinish stayedDraftCellars { edges { node { bottles } } }
           locationsCleared checkInId } }`,
      {
        // Every count its own number, so none can stand in for another.
        "BottleBatchJobActor.get": () => ({
          ...batch,
          bottlesTotal: 21,
          bottlesDone: 1,
          bottlesFailed: 2,
          bottlesSkipped: 3,
          bottlesUndone: 4,
          bottlesStayed: 5,
          drinksTotal: 17,
          drinksDone: 7,
          draftsMade: 8,
          draftsStayed: 10,
          draftsToFinish: 11,
          stayedDraftCellars: [{ cellarId: CELLAR, bottles: 12 }],
          locationsCleared: 9,
          checkInId: LOG,
        }),
      },
    );
    expect(result.errors).toBeUndefined();
    expect(JSON.parse(JSON.stringify(result.data?.bottleBatch))).toEqual({
      id: BATCH,
      action: "MOVE",
      status: "COMPLETED",
      createdAt: "2026-12-22T10:00:00.000Z",
      finishedAt: "2026-12-22T10:00:01.000Z",
      undoableUntil: "2026-12-23T10:00:01.000Z",
      bottlesTotal: 21,
      bottlesDone: 1,
      bottlesFailed: 2,
      bottlesSkipped: 3,
      bottlesUndone: 4,
      bottlesStayed: 5,
      drinksTotal: 17,
      drinksDone: 7,
      draftsMade: 8,
      draftsStayed: 10,
      draftsToFinish: 11,
      stayedDraftCellars: { edges: [{ node: { bottles: 12 } }] },
      locationsCleared: 9,
      checkInId: LOG,
    });
  });

  it("asks for the page of entries the caller named", async () => {
    const { result, calls } = await run(
      `{ bottleBatch(id: "${BATCH}") {
           entries(first: 2, after: "c", status: [FAILED, STAYED]) {
             totalCount pageInfo { hasNextPage endCursor }
             edges { cursor node {
               id status code cellarItemId draftId rowIndex bottles } } } } }`,
      {
        "BottleBatchJobActor.get": () => batch,
        "BottleBatchJobActor.entries": () => ({
          entries: [
            {
              cursor: "d",
              node: {
                seq: 4,
                status: "STAYED",
                code: "CHANGED",
                cellarItemId: null,
                draftId: DRAFT,
                rowIndex: 7,
                bottles: 3,
              },
            },
          ],
          hasNextPage: true,
          hasPreviousPage: true,
          totalCount: 9,
        }),
      },
    );
    expect(result.errors).toBeUndefined();
    expect(calls.find(({ method }) => method === "entries")?.args[1]).toEqual({
      page: expect.objectContaining({ first: 2, after: "c" }),
      status: ["FAILED", "STAYED"],
    });
    expect(result.data?.bottleBatch).toEqual({
      entries: {
        totalCount: 9,
        pageInfo: { hasNextPage: true, endCursor: "d" },
        edges: [
          {
            cursor: "d",
            node: {
              id: `${BATCH}:4`,
              status: "STAYED",
              code: "CHANGED",
              cellarItemId: null,
              draftId: DRAFT,
              rowIndex: 7,
              bottles: 3,
            },
          },
        ],
      },
    });
  });

  it("does not hide a fault as a batch that is not there", async () => {
    const { result } = await run(read(BATCH), {
      "BottleBatchJobActor.get": () => {
        throw new Error("the database is away");
      },
    });
    expect(result.errors).toHaveLength(1);
  });

  it("names a deleted cellar as null, with its bottles", async () => {
    const { result } = await run(
      `{ bottleBatch(id: "${BATCH}") {
           bottleIds
           cellars(first: 5) { edges { node { bottles cellar { id } } } }
           entries(first: 5, status: [FAILED]) { edges { node { id code } } }
         } }`,
      {
        "BottleBatchJobActor.get": () => batch,
        "BottleBatchJobActor.bottleIds": () => ["a"],
        "BottleBatchJobActor.entries": () => ({
          entries: [
            {
              cursor: "c",
              node: {
                seq: 1,
                status: "FAILED",
                code: "NOT_FOUND",
                cellarItemId: "b",
                draftId: null,
                rowIndex: null,
                bottles: 1,
              },
            },
          ],
          hasNextPage: false,
          hasPreviousPage: false,
          totalCount: 1,
        }),
        "CellarActor.get": () => {
          throw new NotFoundError("no such cellar");
        },
      },
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.bottleBatch).toEqual({
      bottleIds: ["a"],
      cellars: { edges: [{ node: { bottles: 1, cellar: null } }] },
      entries: { edges: [{ node: { id: `${BATCH}:1`, code: "NOT_FOUND" } }] },
    });
  });

  it("stoppedBatch asks for the one behind the last (LB26)", async () => {
    const { result, calls } = await run(
      "{ me { stoppedBatch(actions: [IMPORT]) { id } } }",
      {
        "UserActor.lastBatch": () => BATCH,
        "BottleBatchJobActor.get": () => batch,
      },
    );
    expect(result.data?.me).toEqual({ stoppedBatch: { id: BATCH } });
    expect(calls.find(({ method }) => method === "lastBatch")?.args[1]).toEqual(
      { cellarId: null, actions: ["IMPORT"], stopped: true },
    );
  });

  it("stoppedBatch passes over the ones put away (LB47)", async () => {
    const { calls } = await run(
      `{ me { stoppedBatch(except: ["${CELLAR}"]) { id } } }`,
      { "UserActor.lastBatch": () => null },
    );
    expect(calls.find(({ method }) => method === "lastBatch")?.args[1]).toEqual(
      { cellarId: null, actions: null, stopped: true, except: [CELLAR] },
    );
  });

  it("lastBatch reads the id UserActor names, and none when it names none", async () => {
    const document = `{ me { lastBatch(cellarId: "${CELLAR}", actions: [MOVE]) { id } } }`;
    const found = await run(document, {
      "UserActor.lastBatch": () => BATCH,
      "BottleBatchJobActor.get": () => batch,
    });
    expect(found.result.data?.me).toEqual({ lastBatch: { id: BATCH } });
    expect(found.calls[0]?.args[1]).toEqual({
      cellarId: CELLAR,
      actions: ["MOVE"],
    });
    const none = await run(document, { "UserActor.lastBatch": () => null });
    expect(none.result.data?.me).toEqual({ lastBatch: null });
  });
});
