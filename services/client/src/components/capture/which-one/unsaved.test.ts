import { expect, spyOn, test } from "bun:test";
import type { Client } from "urql";
import * as toaster from "@/components/app/notify";
import { keepCode } from "./unsaved";

const beer = { id: "b1", type: "BEER" as const };

/** A client that answers by operation name, or not at all. */
const clientOf = (answers: Record<string, unknown>): Client =>
  ({
    executeQuery: ({ query }: { query: unknown }) => {
      const { definitions } = query as {
        definitions: { name?: { value: string } }[];
      };
      const data = answers[definitions[0]?.name?.value ?? ""];
      return {
        subscribe: (then: (result: object) => void) => {
          queueMicrotask(() => then({ data }));
          return { unsubscribe: () => {} };
        },
      };
    },
  }) as unknown as Client;

const draft = (more: object = {}) => ({
  itemOnboarding: {
    __typename: "ItemOnboarding",
    id: "o1",
    status: "MATCHED",
    itemType: "BEER",
    itemId: "b1",
    barcode: null,
    draftFields: {
      name: "Ferryman Amber",
      description: "Gift from a friend",
      attributes: { internationalBitternessUnit: 40, vintage: "2019" },
    },
    confirmedFields: ["name", "vintage"],
    ...more,
  },
});
const drink = (more: object = {}) => ({
  item: {
    __typename: "QueryItemSuccess",
    data: { __typename: "Beer", id: "b1", barcode: null, ...more },
  },
});

const saidBy = async (
  answers: Record<string, unknown>,
  input: Parameters<typeof keepCode>[1],
): Promise<unknown[]> => {
  const notify = spyOn(toaster, "notify").mockImplementation(() => "");
  try {
    await keepCode(clientOf(answers), input);
    return notify.mock.calls.map(([line]) => line);
  } finally {
    notify.mockRestore();
  }
};

const DETAILS =
  "This beer was already in the catalog. Your details weren’t saved.";

test("R-511: a draft put away says which of its typed details were lost", async () => {
  const of = (confirmedFields: string[]) =>
    saidBy(
      { DraftNow: draft({ confirmedFields }), ItemSummary: drink() },
      { onboardingId: "o1", item: beer },
    );
  expect(await of(["name", "description"])).toEqual([DETAILS]);
  expect(await of(["internationalBitternessUnit"])).toEqual([DETAILS]);
  // Read off the label, and what the two were matched by: nobody's loss.
  expect(await of(["name", "vintage"])).toEqual([]);
  expect(await of([])).toEqual([]);
});

test("R-511: a detail the drink has is not lost, however it is written", async () => {
  expect(
    await saidBy(
      {
        DraftNow: draft({
          confirmedFields: ["description", "internationalBitternessUnit"],
        }),
        ItemSummary: drink({
          description: "Gift from a friend",
          internationalBitternessUnit: 40.0,
        }),
      },
      { onboardingId: "o1", item: beer },
    ),
  ).toEqual([]);
});

test("R-511: a draft that made a drink of its own took its details with it", async () => {
  const answers = {
    DraftNow: draft({ confirmedFields: ["description"] }),
    DraftItem: draft({ status: "COMPLETED" }),
    ItemSummary: drink(),
  };
  expect(await saidBy(answers, { onboardingId: "o1" })).toEqual([]);
  expect(
    await saidBy({ ...answers, DraftItem: draft() }, { onboardingId: "o1" }),
  ).toEqual([DETAILS]);
});

test("R-511: what was typed is said lost when the drink can't be read", async () => {
  expect(
    await saidBy({}, { item: beer, typed: { description: "Gift" } }),
  ).toEqual([DETAILS]);
});
