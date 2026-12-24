/**
 * qa2 PR 2: the new reads and the draft filters, as calls to their actors
 * against a stub sidecar.
 */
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

/** Runs one selection and answers its data, and each actor's input. */
const run = async (
  document: string,
  handlers: Parameters<typeof stubSidecar>[0],
  as: typeof viewer | null = viewer,
) => {
  const { invoke, calls } = stubSidecar(handlers);
  const result = await execute({
    schema,
    document: parse(document),
    contextValue: testContext(invoke, as),
  });
  expect(result.errors).toBeUndefined();
  return { data: result.data, sent: calls.map(({ args }) => args[1]) };
};

const emptyPage = {
  entries: [],
  hasNextPage: false,
  hasPreviousPage: false,
  totalCount: 0,
};

describe("Viewer", () => {
  it("drinkTonight passes the zone, the cellar and how many of each reason", async () => {
    const { data, sent } = await run(
      `{ me { drinkTonight(timeZone: "Europe/Paris", cellarId: "${CELLAR}") {
           skipped picks(first: 60) { totalCount } } } }`,
      {
        "CellarsCollectionActor.drinkTonight": () => ({
          picks: [],
          skipped: 2,
        }),
      },
    );
    expect(sent).toEqual([
      { timeZone: "Europe/Paris", cellarId: CELLAR, first: 20 },
    ]);
    expect(data?.me).toEqual({
      drinkTonight: { skipped: 2, picks: { totalCount: 0 } },
    });
  });

  it("itemGroups passes a cellar's own arguments, and its page's counts", async () => {
    const { data, sent } = await run(
      `{ me { itemGroups(first: 10, types: [WINE], search: "malbec") {
           bottleCount meaning totalCount } } }`,
      {
        "CellarsCollectionActor.itemGroups": () => ({
          ...emptyPage,
          bottleCount: 7,
          meaning: "USED",
        }),
      },
    );
    expect(sent[0]).toMatchObject({
      types: ["WINE"],
      search: "malbec",
      status: "ACTIVE",
      sort: null,
    });
    expect(data?.me).toMatchObject({ itemGroups: { bottleCount: 7 } });
  });
});

describe("not tonight", () => {
  const item = `{ type: WINE, id: "${WINE}" }`;
  it.each([
    [
      "skipTonight",
      `(item: ${item}, timeZone: "Europe/Paris")`,
      { item: { type: "WINE", id: WINE }, timeZone: "Europe/Paris" },
    ],
    ["unskipTonight", `(item: ${item})`, { type: "WINE", id: WINE }],
    ["clearTonightSkips", "", undefined],
  ])("%s answers how many are put away", async (field, args, carried) => {
    const document = `mutation { ${field}${args} {
      __typename ... on TonightSkips { skipped } } }`;
    const { data, sent } = await run(document, {
      [`UserActor.${field}`]: () => 3,
    });
    expect(data?.[field]).toEqual({ __typename: "TonightSkips", skipped: 3 });
    expect(sent).toEqual([carried]);
    const out = await run(document, {}, null);
    expect(out.data?.[field]).toEqual({ __typename: "ForbiddenError" });
  });
});

describe("To finish", () => {
  const list = (args: string) =>
    `{ toFinish(first: 5${args}) { ... on ToFinishConnection { totalCount } } }`;
  const handlers = { "DraftsCollectionActor.toFinish": () => [] };

  it("asks for a narrowed list only when the client narrows it", async () => {
    expect((await run(list(""), handlers)).sent).toEqual([{}]);
    expect(
      (await run(list(", needs: [NO_YEAR], ready: false"), handlers)).sent,
    ).toEqual([{ needs: ["NO_YEAR"], ready: false }]);
  });

  it("toFinishSummary counts, and is all zeros when signed out", async () => {
    const document = `{ toFinishSummary { total readyBottles
      needs(first: 7) { edges { node { need count } } } } }`;
    const { data } = await run(document, {
      "DraftsCollectionActor.toFinishSummary": () => ({
        total: 3,
        readyDrinks: 1,
        readyBottles: 6,
        newDrinks: 0,
        cellars: [],
        needs: [{ need: "NO_NAME", count: 2 }],
      }),
    });
    expect(data?.toFinishSummary).toEqual({
      total: 3,
      readyBottles: 6,
      needs: { edges: [{ node: { need: "NO_NAME", count: 2 } }] },
    });
    const out = await run(document, {}, null);
    expect(out.data?.toFinishSummary).toEqual({
      total: 0,
      readyBottles: 0,
      needs: { edges: [] },
    });
  });
});
