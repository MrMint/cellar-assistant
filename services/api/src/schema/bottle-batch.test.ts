/**
 * qa2 PR 2: what each batch mutation asks `BottleBatchJobActor` for, against a
 * stub sidecar, and what is refused before any actor runs.
 */
import type { BottleBatchDto } from "@cellar-assistant/contracts";
import { NotFoundError, notBuilt } from "@cellar-assistant/contracts";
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
