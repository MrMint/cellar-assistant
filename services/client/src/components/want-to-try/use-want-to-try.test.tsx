/**
 * R-51: Want to try stays mounted behind the page you save from. A change the
 * server confirmed, its Undo included, re-reads the pages, for drinks, recipes
 * and places alike; a refused one changes nothing.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { WantToTryTarget } from "./adapter";

GlobalRegistrator.register({ url: "http://localhost/wines/w1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
}));
let invalidations = 0;
mock.module("@/lib/cache/invalidate-pages", () => ({
  invalidatePages: async () => {
    invalidations += 1;
  },
}));
let undo: (() => void) | undefined;
mock.module("@/components/app/notify", () => ({
  notify: (_message: string, options: { undo?: () => void } = {}) => {
    undo = options.undo;
  },
}));
let refused = false;
globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  const { variables } = JSON.parse(String(init?.body)) as {
    variables: { wantToTry: boolean };
  };
  return new Response(
    JSON.stringify({
      data: {
        setWantToTry: refused
          ? { __typename: "NotFoundError", message: "gone" }
          : {
              __typename: "SetWantToTryPayload",
              wantToTry: variables.wantToTry,
              changed: true,
            },
      },
    }),
    { headers: { "content-type": "application/json" } },
  );
}) as typeof fetch;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, fetchExchange, Provider } = await import("urql");
const { WantToTryButton } = await import("./WantToTryButton");

const client = new Client({
  url: "http://localhost/api/graphql",
  exchanges: [fetchExchange],
  preferGetMethod: false,
});
let root: ReturnType<typeof createRoot>;
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
const press = async (target: WantToTryTarget, saved: boolean) => {
  await act(async () =>
    root.render(
      <Provider value={client}>
        <WantToTryButton target={target} saved={saved} />
      </Provider>,
    ),
  );
  await act(async () => document.querySelector("button")?.click());
  await settle();
};

beforeEach(() => {
  invalidations = 0;
  undo = undefined;
  refused = false;
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const targets: WantToTryTarget[] = [
  { kind: "ITEM", itemType: "WINE", itemId: "w1" },
  { kind: "RECIPE", recipeId: "r1" },
  { kind: "PLACE", placeId: "p1" },
];
for (const target of targets) {
  for (const saved of [false, true]) {
    test(`${target.kind}: ${saved ? "taking off" : "adding"}, and Undo, re-read the pages`, async () => {
      await press(target, saved);
      assert.equal(invalidations, 1);
      await act(async () => undo?.());
      await settle();
      assert.equal(invalidations, 2);
    });
  }
}

test("a refused change re-reads nothing", async () => {
  refused = true;
  await press(targets[0] as WantToTryTarget, false);
  assert.equal(invalidations, 0);
});
