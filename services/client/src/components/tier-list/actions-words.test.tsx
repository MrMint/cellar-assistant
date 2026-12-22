/** RESILIENCE-16: a list's failed write is said in words for a person. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import * as urql from "urql";

let error: urql.CombinedError;
mock.module("urql", () => ({
  ...urql,
  useMutation: () => [{ fetching: false }, async () => ({ error })],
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
