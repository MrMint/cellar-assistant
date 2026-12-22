/** H-61: a recipe photo that can't be read still has a way on. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
const pushed: string[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: (href: string) => pushed.push(href),
    replace: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/add",
  useSearchParams: () => new URLSearchParams(),
}));
const job = await import("@/components/recipe/useRecipePhotoJob");
mock.module("@/components/recipe/useRecipePhotoJob", () => ({
  ...job,
  useRecipePhotoJob: () => ({
    phase: { kind: "failed", reason: "The photo is too blurry to read." },
    start: async () => {},
    stop: async () => {},
    reset: () => {},
  }),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { RecipeCapture } = await import("./RecipeCapture");

test("a failed read offers Paste it beside Try again", async () => {
  const root = createRoot(
    document.body.appendChild(document.createElement("div")),
  );
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
  });
  await act(async () =>
    root.render(
      <Provider value={client}>
        <RecipeCapture initialPhoto="data:image/jpeg;base64,/9j/AA==" />
      </Provider>,
    ),
  );
  const button = (words: string) =>
    [...document.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === words,
    );
  assert.ok(button("Try again"));
  await act(async () => button("Paste it")?.click());
  assert.deepEqual(pushed, ["/recipes/new?source=paste"]);
  await act(async () => root.unmount());
});
