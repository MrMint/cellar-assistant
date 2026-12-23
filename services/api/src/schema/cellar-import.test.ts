/**
 * J-44 (MC-import): the two import fields' GraphQL surface against a stub
 * sidecar — each one `CellarActor` call on the cellar named, the 500-row
 * bound refused before any actor runs, the actor's refusals typed on the
 * result union, and the lists as connections (§1.5).
 */
import {
  ForbiddenError,
  type ImportCellarItemsResultDto,
  type ImportMatchDto,
  NotFoundError,
} from "@cellar-assistant/contracts";
import { execute, parse } from "graphql";
import { describe, expect, it } from "vitest";
import { MAX_IMPORT_ROWS } from "../limits.ts";
import { stubSidecar, testContext } from "../testing.ts";
import { schema } from "./index.ts";

const run = (
  document: string,
  context: ReturnType<typeof testContext>,
  variableValues?: Record<string, unknown>,
) =>
  execute({
    schema,
    document: parse(document),
    contextValue: context,
    variableValues,
  });

const viewer = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "test@test.com",
  emailVerified: true,
  role: "user" as const,
};
const CELLAR_ID = "22222222-2222-4222-8222-222222222222";
const WINE_ID = "33333333-3333-4333-8333-333333333333";
const IMPORT_ID = "55555555-5555-4555-8555-555555555555";

const MATCHES = `query Matches($cellarId: ID!, $rows: [ImportRowInput!]!) {
  importMatches(cellarId: $cellarId, rows: $rows) {
    __typename
    ... on ImportMatches {
      totalCount
      matches(first: 100) {
        edges { node { rowIndex status
          candidates(first: 3) { edges { node { itemId name itemType vintage maker score } } } } }
      }
    }
  }
}`;

const IMPORT = `mutation Import($input: ImportCellarItemsInput!) {
  importCellarItems(input: $input) {
    __typename
    ... on ImportCellarItemsPayload {
      added toFinish
      rows(first: 100) { totalCount edges { node { rowIndex cellarItemId cellarItemIds draftId } } }
    }
  }
}`;

describe("importMatches (J-44)", () => {
  it("is one CellarActor.importMatches call on the cellar, answered as connections", async () => {
    const answer: ImportMatchDto[] = [
      {
        rowIndex: 0,
        status: "MATCH",
        candidates: [
          {
            itemId: WINE_ID,
            name: "Syrah",
            itemType: "WINE",
            vintage: 2020,
            maker: "Quillmarsh",
            score: 1,
          },
          {
            itemId: IMPORT_ID,
            name: "Syrah",
            itemType: "WINE",
            vintage: null,
            score: 0.5,
          },
        ],
      },
      { rowIndex: 1, status: "NEW", candidates: [] },
    ];
    const { invoke, calls } = stubSidecar({
      "CellarActor.importMatches": () => answer,
    });
    const result = await run(MATCHES, testContext(invoke, viewer), {
      cellarId: CELLAR_ID,
      rows: [
        {
          rowIndex: 0,
          name: "Syrah",
          itemType: "WINE",
          vintage: 2020,
          quantity: 2,
          maker: "Quillmarsh",
        },
        { rowIndex: 1, name: "Unknown" },
        // A blank cell of a file that has makers: said, not left out (R-336).
        { rowIndex: 2, name: "Brut", nonVintage: true, maker: "" },
      ],
    });
    expect(result.errors).toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      actorType: "CellarActor",
      actorId: CELLAR_ID,
    });
    expect(calls[0]?.args[1]).toEqual([
      {
        rowIndex: 0,
        name: "Syrah",
        itemType: "WINE",
        vintage: 2020,
        quantity: 2,
        maker: "Quillmarsh",
      },
      {
        rowIndex: 1,
        name: "Unknown",
        itemType: null,
        vintage: null,
        quantity: null,
      },
      {
        rowIndex: 2,
        name: "Brut",
        itemType: null,
        vintage: null,
        nonVintage: true,
        quantity: null,
        maker: "",
      },
    ]);
    expect(result.data?.importMatches).toEqual({
      __typename: "ImportMatches",
      totalCount: 2,
      matches: {
        edges: [
          {
            node: {
              rowIndex: 0,
              status: "MATCH",
              candidates: {
                edges: [
                  {
                    node: {
                      itemId: WINE_ID,
                      name: "Syrah",
                      itemType: "WINE",
                      vintage: 2020,
                      maker: "Quillmarsh",
                      score: 1,
                    },
                  },
                  {
                    node: {
                      itemId: IMPORT_ID,
                      name: "Syrah",
                      itemType: "WINE",
                      vintage: null,
                      maker: null,
                      score: 0.5,
                    },
                  },
                ],
              },
            },
          },
          { node: { rowIndex: 1, status: "NEW", candidates: { edges: [] } } },
        ],
      },
    });
  });

  it("refuses over 500 rows before any actor runs", async () => {
    const { invoke, calls } = stubSidecar({});
    const rows = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => ({
      rowIndex: i,
      name: `Row ${i}`,
    }));
    const result = await run(MATCHES, testContext(invoke, viewer), {
      cellarId: CELLAR_ID,
      rows,
    });
    expect(result.data?.importMatches).toMatchObject({
      __typename: "ValidationError",
    });
    expect(calls).toEqual([]);
  });

  it("surfaces the actor's refusal of a cellar you may not add to, typed", async () => {
    const { invoke } = stubSidecar({
      "CellarActor.importMatches": () => {
        throw new NotFoundError(`cellar ${CELLAR_ID} not found`);
      },
    });
    const result = await run(MATCHES, testContext(invoke, viewer), {
      cellarId: CELLAR_ID,
      rows: [{ rowIndex: 0, name: "A" }],
    });
    expect(result.data?.importMatches).toEqual({ __typename: "NotFoundError" });
  });
});

describe("importCellarItems (J-44)", () => {
  const rows = [
    {
      rowIndex: 0,
      itemId: WINE_ID,
      itemType: "WINE",
      name: "Syrah",
      quantity: 2,
    },
    {
      rowIndex: 1,
      itemType: "BEER",
      name: "Porter",
      maker: "Saltmarsh",
      vintage: 2021,
      quantity: 3,
      askWhichOne: true,
    },
  ];

  it("checks every row in the cellar, then opens each draft at the id it answered", async () => {
    const answer: ImportCellarItemsResultDto = {
      added: 2,
      toFinish: 1,
      rows: [
        {
          rowIndex: 0,
          cellarItemId: "66666666-6666-4666-8666-666666666666",
          cellarItemIds: [
            "66666666-6666-4666-8666-666666666666",
            "88888888-8888-4888-8888-888888888888",
          ],
          draftId: null,
        },
        {
          rowIndex: 1,
          cellarItemId: null,
          cellarItemIds: [],
          draftId: "77777777-7777-4777-8777-777777777777",
        },
      ],
    };
    const { invoke, calls } = stubSidecar({
      "CellarActor.importItems": () => answer,
      "ItemOnboardingActor.openImportDraft": () => ({}),
    });
    const result = await run(IMPORT, testContext(invoke, viewer), {
      input: { cellarId: CELLAR_ID, importId: IMPORT_ID, rows },
    });
    expect(result.errors).toBeUndefined();
    expect(calls).toHaveLength(2);
    // §1.2: the draft is ItemOnboardingActor's row, at the cellar's id for it.
    expect(calls[1]).toMatchObject({
      actorType: "ItemOnboardingActor",
      actorId: "77777777-7777-4777-8777-777777777777",
      method: "openImportDraft",
    });
    expect(calls[1]?.args[1]).toEqual({
      cellarId: CELLAR_ID,
      itemType: "BEER",
      name: "Porter",
      // VF-2, R-121: the maker, and that the row was unsure, go with it.
      maker: "Saltmarsh",
      vintage: 2021,
      // CAPTURE-13: a new item's count waits on its draft.
      quantity: 3,
      askWhichOne: true,
    });
    expect(calls[0]).toMatchObject({
      actorType: "CellarActor",
      actorId: CELLAR_ID,
      method: "importItems",
    });
    expect(calls[0]?.args[1]).toEqual({
      importId: IMPORT_ID,
      rows: [
        {
          rowIndex: 0,
          itemId: WINE_ID,
          itemType: "WINE",
          name: "Syrah",
          maker: null,
          vintage: null,
          quantity: 2,
          askWhichOne: false,
        },
        {
          rowIndex: 1,
          itemId: null,
          itemType: "BEER",
          name: "Porter",
          maker: "Saltmarsh",
          vintage: 2021,
          quantity: 3,
          askWhichOne: true,
        },
      ],
    });
    expect(result.data?.importCellarItems).toEqual({
      __typename: "ImportCellarItemsPayload",
      added: 2,
      toFinish: 1,
      rows: {
        totalCount: 2,
        edges: answer.rows.map((node) => ({ node })),
      },
    });
  });

  it("refuses over 500 rows before any actor runs", async () => {
    const { invoke, calls } = stubSidecar({});
    const many = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => ({
      rowIndex: i,
      itemType: "WINE",
      name: `Row ${i}`,
      quantity: 1,
    }));
    const result = await run(IMPORT, testContext(invoke, viewer), {
      input: { cellarId: CELLAR_ID, importId: IMPORT_ID, rows: many },
    });
    expect(result.data?.importCellarItems).toMatchObject({
      __typename: "ValidationError",
    });
    expect(calls).toEqual([]);
  });

  it("surfaces a cellar you may see but not add to as ForbiddenError", async () => {
    const { invoke } = stubSidecar({
      "CellarActor.importItems": () => {
        throw new ForbiddenError(`cellar ${CELLAR_ID} is not yours to change`);
      },
    });
    const result = await run(IMPORT, testContext(invoke, viewer), {
      input: { cellarId: CELLAR_ID, importId: IMPORT_ID, rows },
    });
    expect(result.data?.importCellarItems).toEqual({
      __typename: "ForbiddenError",
    });
  });
});

describe("takeBackCellarItems (CAPTURE-15)", () => {
  const TAKE_BACK = `mutation TakeBack($cellarId: ID!, $ids: [ID!]!) {
    takeBackCellarItems(cellarId: $cellarId, cellarItemIds: $ids) {
      __typename
      ... on TakenBackCellarItems { removedIds keptIds missingIds }
    }
  }`;
  const ids = [WINE_ID, IMPORT_ID];

  it("is one CellarActor call on the cellar, answering each list", async () => {
    const { invoke, calls } = stubSidecar({
      "CellarActor.takeBackItems": () => ({
        removed: [WINE_ID],
        kept: [IMPORT_ID],
        missing: [],
      }),
    });
    const result = await run(TAKE_BACK, testContext(invoke, viewer), {
      cellarId: CELLAR_ID,
      ids,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      actorType: "CellarActor",
      actorId: CELLAR_ID,
      method: "takeBackItems",
    });
    expect(calls[0]?.args[1]).toEqual(ids);
    expect(result.data?.takeBackCellarItems).toEqual({
      __typename: "TakenBackCellarItems",
      removedIds: [WINE_ID],
      keptIds: [IMPORT_ID],
      missingIds: [],
    });
  });

  it("answers a cellar you cannot see as NotFoundError", async () => {
    const { invoke } = stubSidecar({
      "CellarActor.takeBackItems": () => {
        throw new NotFoundError("not found");
      },
    });
    const result = await run(TAKE_BACK, testContext(invoke, viewer), {
      cellarId: CELLAR_ID,
      ids,
    });
    expect(result.data?.takeBackCellarItems).toEqual({
      __typename: "NotFoundError",
    });
  });
});

describe("takeBackImportDrafts (VF-3)", () => {
  const TAKE_BACK = `mutation TakeBack($ids: [ID!]!) {
    takeBackImportDrafts(draftIds: $ids) {
      __typename
      ... on TakenBackImportDrafts { removedIds keptIds missingIds }
    }
  }`;

  it("asks each draft once, and one that isn't yours is only missing", async () => {
    const [mine, changed, theirs, gone] = [1, 2, 3, 4].map(
      (n) => `${n}1111111-1111-4111-8111-111111111111`,
    );
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.takeBackImportDraft": (actorId) => {
        if (actorId === theirs) throw new NotFoundError("not found");
        return {
          outcome:
            actorId === mine
              ? "removed"
              : actorId === changed
                ? "kept"
                : "gone",
        };
      },
    });
    const result = await run(TAKE_BACK, testContext(invoke, viewer), {
      ids: [mine, changed, theirs, gone, mine],
    });
    expect(calls).toHaveLength(4);
    expect(result.data?.takeBackImportDrafts).toEqual({
      __typename: "TakenBackImportDrafts",
      removedIds: [mine],
      keptIds: [changed],
      missingIds: [theirs, gone],
    });
  });

  it("refuses over 500 before any actor runs", async () => {
    const { invoke, calls } = stubSidecar({});
    const result = await run(TAKE_BACK, testContext(invoke, viewer), {
      ids: Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => `d${i}`),
    });
    expect(result.data?.takeBackImportDrafts).toMatchObject({
      __typename: "ValidationError",
    });
    expect(calls).toEqual([]);
  });
});
