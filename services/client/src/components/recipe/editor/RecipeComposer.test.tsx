/** VF-14: the New recipe page gives up on a read that keeps failing. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/recipes/new?from=paste" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/recipes/new",
  useSearchParams: () => new URLSearchParams(),
}));
const caps = await import("@/lib/ai/capabilities");
mock.module("@/lib/ai/capabilities", () => ({
  ...caps,
  isOffered: () => true,
}));
type Phase = import("./useRecipeJob").RecipeJobPhase;
let phase: Phase | null = null;
mock.module("./useRecipeJob", () => ({
  useRecipeJob: (jobId: string | null) => (jobId === null ? null : phase),
}));
const sent: string[] = [];
globalThis.fetch = (async (_: unknown, init?: { body?: unknown }) => {
  const query = String(
    (JSON.parse(String(init?.body ?? "{}")) as { query?: string }).query,
  );
  const name = /(?:mutation|query)\s+(\w+)/.exec(query)?.[1] ?? "";
  sent.push(name);
  const job = { __typename: "RecipePhotoJob", id: "j", jobId: "j" };
  const data = name.startsWith("Start") ? { startRecipeTextJob: job } : {};
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { RecipeComposer } = await import("./RecipeComposer");

test("VF-14: it says it is trying again, then stops the job and offers the text again", async () => {
  const root = createRoot(
    document.body.appendChild(document.createElement("div")),
  );
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    preferGetMethod: false,
  });
  const show = async (next: Phase | null) => {
    phase = next;
    await act(async () =>
      root.render(
        <Provider value={client}>
          <RecipeComposer source="paste" />
        </Provider>,
      ),
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  };
  const text = () => document.body.textContent ?? "";
  const running = (attempts: number): Phase => ({
    kind: "running",
    stage: "EXTRACT",
    attempts,
    lastError: "The reader gave no answer.",
    cancelRequested: false,
    recipeId: null,
  });
  await show(null);
  const box = document.querySelector("textarea");
  assert.ok(box, text());
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(box),
      "value",
    )?.set?.call(
      box,
      "Negroni: gin, vermouth, bitter. Stir with ice and strain.",
    );
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  phase = running(1);
  await act(async () =>
    document
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  await show(running(1));
  assert.match(text(), /Trying again/);
  const before = sent.length;
  await show(running(3));
  assert.match(text(), /The reader gave no answer/);
  assert.doesNotMatch(text(), /Trying again/);
  assert.ok(
    [...document.querySelectorAll("button")].some(
      (b) => b.textContent?.trim() === "Edit the text",
    ),
  );
  assert.equal(sent.length, before + 1, "the job is cancelled once");
  assert.match(sent.at(-1) ?? "", /Cancel/);
  await act(async () => root.unmount());
});
