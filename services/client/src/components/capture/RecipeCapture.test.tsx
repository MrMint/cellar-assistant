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
type Phase = import("@/components/recipe/useRecipePhotoJob").RecipePhotoPhase;
let phase: Phase = {
  kind: "failed",
  reason: "The photo is too blurry to read.",
};
let stops = 0;
let starts = 0;
const job = await import("@/components/recipe/useRecipePhotoJob");
const stop = async () => {
  stops += 1;
};
mock.module("@/components/recipe/useRecipePhotoJob", () => ({
  ...job,
  useRecipePhotoJob: () => ({
    phase,
    start: async () => {
      starts += 1;
      phase = { kind: "uploading" };
    },
    stop,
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
  assert.deepEqual(pushed, ["/recipes/new?from=paste"]);
  await act(async () => root.unmount());
});

test("VF-14: a read that keeps failing says it is trying again, then stops with a way on", async () => {
  const running = (attempts: number): Phase => ({
    kind: "running",
    jobId: "j",
    stage: "EXTRACT",
    attempts,
    lastError: attempts === 0 ? null : "We couldn't read this photo.",
    cancelRequested: false,
  });
  const root = createRoot(
    document.body.appendChild(document.createElement("div")),
  );
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
  });
  const show = async (next: Phase) => {
    phase = next;
    await act(async () =>
      root.render(
        <Provider value={client}>
          <RecipeCapture initialPhoto="data:image/jpeg;base64,/9j/AA==" />
        </Provider>,
      ),
    );
  };
  const text = () => document.body.textContent ?? "";
  const button = (words: string) =>
    [...document.querySelectorAll("button")].find((b) =>
      b.textContent?.includes(words),
    );
  await show(running(1));
  assert.match(text(), /Trying again/);
  assert.doesNotMatch(text(), /Retry|couldn't read/);
  assert.equal(stops, 0);
  await show(running(3));
  assert.equal(stops, 1);
  assert.match(text(), /The recipe wasn’t read/);
  // The stop landing is not "Stopped".
  await show({ kind: "cancelled" });
  assert.doesNotMatch(text(), /Stopped|Trying again/);
  assert.equal(button("Stop"), undefined);
  assert.ok(button("Retake"));
  assert.ok(button("Paste it"));
  const before = starts;
  await act(async () => button("Try again")?.click());
  assert.equal(starts, before + 1);
  await act(async () => root.unmount());
});
