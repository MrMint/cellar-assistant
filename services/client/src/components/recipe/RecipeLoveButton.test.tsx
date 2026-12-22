/**
 * R-14: a recipe's heart refreshes the pages once its write lands, so
 * Favorites, visited before the tap, follows it. A refused write does not.
 * What the heart writes and draws is `recipe-love.test.tsx`.
 */
import { spyOn } from "bun:test";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/recipes/r1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let refreshes = 0;
const refreshModule = await import("@/hooks/useBackgroundRefresh");
const refreshSpy = spyOn(refreshModule, "refreshPages").mockImplementation(
  () => {
    refreshes += 1;
  },
);
after(() => refreshSpy.mockRestore());

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { RecipeLoveButton } = await import("./RecipeLoveButton");

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

/** Turn the heart off, and answer the write with `payload`. */
async function tapOff(payload: Record<string, unknown>) {
  refreshes = 0;
  let answer = () => {};
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const answers: typeof fetch = async () => {
    await held;
    return new Response(JSON.stringify({ data: { setRecipeLove: payload } }), {
      headers: { "content-type": "application/json" },
    });
  };
  const client = new Client({
    url: "http://test.invalid/graphql",
    exchanges: [fetchExchange],
    fetch: answers,
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <Provider value={client}>
        <RecipeLoveButton recipeId="r1" loved />
      </Provider>,
    ),
  );
  const heart = host.querySelector<HTMLButtonElement>("button[aria-pressed]");
  assert.ok(heart);
  await act(async () => {
    heart.click();
    await settle();
  });
  assert.equal(refreshes, 0, "not before the write answers");
  await act(async () => {
    answer();
    await settle();
  });
  const pressed = heart.getAttribute("aria-pressed");
  await act(async () => root.unmount());
  host.remove();
  return pressed;
}

test("a write that landed refreshes the pages", async () => {
  const pressed = await tapOff({
    __typename: "SetRecipeLovePayload",
    recipeId: "r1",
    loved: false,
    changed: true,
  });
  assert.equal(pressed, "false");
  assert.equal(refreshes, 1);
});

test("a refused write refreshes nothing", async () => {
  const pressed = await tapOff({
    __typename: "NotFoundError",
    code: "NOT_FOUND",
    message: "recipe r1 not found",
  });
  assert.equal(pressed, "true");
  assert.equal(refreshes, 0);
});
