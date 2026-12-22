/** RESILIENCE-16: a list's failed write is said in words for a person. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import * as urql from "urql";

let error: urql.CombinedError | undefined;
let data: object | undefined;
const sent: unknown[] = [];
mock.module("urql", () => ({
  ...urql,
  useMutation: () => [
    { fetching: false },
    async (variables: unknown) => {
      sent.push(variables);
      return { error, data };
    },
  ],
}));
const { useTierListActions } = await import("./actions");

const actions = () => {
  let found: ReturnType<typeof useTierListActions> | undefined;
  const Probe = () => {
    found = useTierListActions();
    return null;
  };
  renderToStaticMarkup(<Probe />);
  assert.ok(found);
  return found;
};

test("a dropped or failed reorder never shows [Network] or [GraphQL]", async () => {
  const reorder = () =>
    actions().reorderBandAction({ band: 1, orderedIds: ["a"] }, "tl");
  error = new urql.CombinedError({
    networkError: new Error("Failed to fetch"),
  });
  assert.deepEqual(await reorder(), {
    success: false,
    error: "The server did not answer. Check your connection and try again.",
  });
  error = new urql.CombinedError({
    graphQLErrors: [{ message: "Unexpected error." }],
  });
  assert.deepEqual(await reorder(), {
    success: false,
    error: "That didn’t go through. Try again in a moment.",
  });
});

test("R-22: an edit sends only the fields it is given, and none sends nothing", async () => {
  error = undefined;
  data = { updateTierList: { __typename: "TierList", id: "tl" } };
  sent.length = 0;
  const edit = actions().editTierListAction;
  await edit("tl", { description: " For Sam " });
  await edit("tl", { privacy: "FRIENDS" });
  assert.deepEqual(await edit("tl", {}), { success: true, tierListId: "tl" });
  assert.deepEqual(sent, [
    { id: "tl", input: { description: "For Sam" } },
    { id: "tl", input: { privacy: "FRIENDS" } },
  ]);
});

test("an edit of somebody else's list is refused, in words", async () => {
  error = undefined;
  data = {
    updateTierList: {
      __typename: "ForbiddenError",
      code: "FORBIDDEN",
      message: "That isn't yours to change.",
    },
  };
  const result = await actions().editTierListAction("tl", { name: "Mine now" });
  assert.equal(result.success, false);
  assert.ok(result.error);
});
