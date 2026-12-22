/**
 * V1-2: /add stays mounted between visits, so a draft to finish can arrive
 * while its Menu or Recipe mode is up. H-47: so can Want to try's Add.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
delete (Element.prototype as { animate?: unknown }).animate;
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/add",
  useSearchParams: () => new URLSearchParams(),
}));
window.matchMedia = ((query: string) =>
  ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }) as unknown as MediaQueryList) as typeof window.matchMedia;

const started: unknown[] = [];
globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  const body = JSON.parse(String(init?.body ?? "{}")) as {
    query?: string;
    variables?: { onboardingId?: string };
  };
  const id = body.variables?.onboardingId;
  const starts = /OnboardingStart/.test(body.query ?? "");
  if (starts) started.push(id);
  return new Response(
    JSON.stringify({
      data: starts
        ? {
            startItemOnboarding: {
              __typename: "ItemOnboarding",
              id,
              itemType: "WINE",
              status: "COMPLETED",
              defaults: { name: "Sotol", wine: { style: "RED" } },
              confirmedFields: [],
              candidates: { __typename: "C", edges: [] },
            },
          }
        : {},
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}) as typeof fetch;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { CaptureSurface } = await import("./CaptureSurface");
const { CAPTURE_PREFS_KEY, readCapturePrefs } =
  await import("@/lib/capture/capture-prefs");

let root: ReturnType<typeof createRoot>;
const render = async (props: Partial<Parameters<typeof CaptureSurface>[0]>) => {
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    preferGetMethod: false,
  });
  await act(async () =>
    root.render(
      <Provider value={client}>
        <CaptureSurface
          type="WINE"
          cellars={[{ id: "home", name: "Home Cellar" }]}
          {...props}
        />
      </Provider>,
    ),
  );
  for (let i = 0; i < 12; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
  }
};
const heading = () => document.querySelector("h1")?.textContent ?? "";
const name = () =>
  document.querySelector<HTMLInputElement>('[name="name"]')?.value;

beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  started.length = 0;
  window.localStorage.setItem(
    CAPTURE_PREFS_KEY,
    JSON.stringify({ mode: "recipe" }),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

describe("an entry that arrives while the surface is up", () => {
  test("V1-2: a draft opens its form over the recipe camera, then the next draft", async () => {
    await render({});
    assert.equal(heading(), "Snap a recipe");
    const first = crypto.randomUUID();
    await render({ resumeId: first });
    assert.deepEqual(started, [first]);
    assert.equal(name(), "Sotol");
    const second = crypto.randomUUID();
    await render({ resumeId: second });
    assert.equal(started.at(-1), second);
    assert.equal(readCapturePrefs().mode, "recipe", "its mode is not a choice");
  });

  test("H-47: Want to try's Add is the label camera, in no cellar", async () => {
    await render({});
    await render({ want: true });
    assert.equal(heading(), "Add to the catalog");
  });

  test("H-47: a plain Add keeps the home cellar", async () => {
    await render({ mode: "bottle" });
    assert.equal(heading(), "Add to Home Cellar");
  });
});
