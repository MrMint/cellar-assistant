/**
 * VB-8: the map tells a list it can't open from one it hasn't read yet, and
 * from a read that failed.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/map" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider } = await import("urql");
const { fetchExchange } = await import("@urql/core");
const { useListGone } = await import("./useOwnPlaces");

/** What the hook says once `answer` (null: none comes) is in. */
async function goneWith(answer: object | null, listId: string | null = "l1") {
  const client = new Client({
    url: "http://localhost/graphql",
    exchanges: [fetchExchange],
    preferGetMethod: false,
    fetch: (() =>
      answer === null
        ? new Promise(() => {})
        : Promise.resolve(
            new Response(JSON.stringify(answer), {
              headers: { "content-type": "application/json" },
            }),
          )) as unknown as typeof fetch,
  });
  const said: boolean[] = [];
  function Probe() {
    said.push(useListGone(listId));
    return null;
  }
  const root = createRoot(document.createElement("div"));
  await act(async () => {
    root.render(
      <Provider value={client}>
        <Probe />
      </Provider>,
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  await act(async () => root.unmount());
  return said.at(-1);
}

test("missing, or not yours to see: gone", async () => {
  const tierList = {
    __typename: "NotFoundError",
    code: "NOT_FOUND",
    message: "tier list l1 not found",
  };
  assert.equal(await goneWith({ data: { tierList } }), true);
});

test("a list you can see, no list, no answer yet, a failed read: not gone", async () => {
  const tierList = { __typename: "TierList", id: "l1", name: "Bars" };
  assert.equal(await goneWith({ data: { tierList } }), false);
  assert.equal(await goneWith(null, null), false);
  assert.equal(await goneWith(null), false);
  assert.equal(await goneWith({ errors: [{ message: "down" }] }), false);
});
