/**
 * R-28: a heart, or your own review, refreshes the page the reviews are on. The list
 * takes the server's new first page and keeps the pages Show more loaded.
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, fetchExchange, Provider } = await import("urql");
const { ItemReviews } = await import("./ItemReviews");

/** The page after the first, as the server has it; null: it can't be read. */
let second: string[] | null = [];
const client = new Client({
  url: "http://test.invalid",
  exchanges: [fetchExchange],
  preferGetMethod: false,
  fetch: (async () =>
    Response.json(
      second === null
        ? { errors: [{ message: "down" }] }
        : {
            data: {
              item: {
                __typename: "QueryItemSuccess",
                data: {
                  __typename: "Item",
                  id: "i1",
                  reviews: connection(second),
                },
              },
            },
          },
    )) as unknown as typeof fetch,
});
const connection = (ids: string[]) => ({
  totalCount: null,
  pageInfo: { hasNextPage: false, endCursor: null },
  edges: ids.map((id) => ({
    cursor: id,
    node: {
      __typename: "ItemReview",
      id,
      score: 4,
      text: null,
      createdAt: "2026-10-08T03:00:00.000Z",
      userId: id,
      user: { __typename: "Profile", id, displayName: id, avatarUrl: null },
    },
  })),
});

const host = document.createElement("div");
document.body.append(host);
let root = createRoot(host);
afterEach(async () => {
  await act(async () => root.unmount());
  root = createRoot(host);
});
/** A server render: every prop is new. */
const draw = (first: string[]) =>
  act(async () => {
    root.render(
      <Provider value={client}>
        <ItemReviews
          itemId="i1"
          type="WINE"
          endCursor={first.at(-1)}
          hasNextPage
          reviews={first.map((id) => ({
            id,
            createdAt: "2026-10-08T03:00:00.000Z",
            score: 4,
            user: { displayName: id, avatarUrl: "" },
            text: null,
          }))}
        />
      </Provider>,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
const tap = (label: string) =>
  act(async () => {
    const button = [...host.querySelectorAll("button")].find((el) =>
      el.textContent?.includes(label),
    );
    assert.ok(button, `no "${label}" button`);
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
const names = () =>
  [...host.querySelectorAll("li .t-head.truncate")].map((el) => el.textContent);

test("a refresh keeps the pages loaded, and brings what is new", async () => {
  second = ["cy"];
  await draw(["ann", "bo"]);
  await tap("ann");
  await tap("Show more reviews");
  assert.deepEqual(names(), ["ann", "bo", "cy"]);
  await draw(["ann", "bo"]);
  assert.deepEqual(names(), ["ann", "bo", "cy"]);
  second = ["bo", "cy"];
  await draw(["new", "ann"]);
  assert.deepEqual(names(), ["new", "ann", "bo", "cy"]);
});

test("a refresh that can't be finished keeps the rows and offers Try again", async () => {
  second = ["cy"];
  await draw(["ann", "bo"]);
  await tap("ann");
  await tap("Show more reviews");
  second = null;
  await draw(["new", "ann"]);
  assert.deepEqual(names(), ["ann", "bo", "cy"]);
  second = ["bo", "cy"];
  await tap("Try again");
  assert.deepEqual(names(), ["new", "ann", "bo", "cy"]);
});
