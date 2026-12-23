/** VH-7 (L3): a saved draft's bottle can go in a cellar, or in none. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
// Radix and vaul read them; happy-dom has neither.
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.setPointerCapture ??= () => {};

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

const DRAFT = "6f1c4a52-3b0e-4b83-8a57-3f8d0f6c2d01";
const HOME = { id: "home", name: "Home Cellar" };
const LAKE = { id: "lake", name: "Lake House" };
let draft: Record<string, unknown> = {
  __typename: "ItemOnboarding",
  id: DRAFT,
  status: "CONFIRMED",
  itemType: "WINE",
  displayName: "Margaux",
  cellarId: "home",
  quantity: 2,
  frontLabelImageId: null,
  reopenCount: 0,
  updatedAt: "2026-12-07T10:00:00Z",
  itemId: "0b7d1f6e-52a4-4c0a-9d3e-7a1b2c3d4e5f",
};

type Sent = { query: string; variables: Record<string, unknown> };
let sent: Sent[] = [];
globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body ?? "{}")) as Sent;
  sent.push(body);
  const data = body.query.includes("mutation")
    ? { answer: { __typename: "NotFoundError", code: "NOT_FOUND" } }
    : body.query.includes("myCellars")
      ? { myCellars: { __typename: "CellarConnection", edges: [] } }
      : { itemOnboarding: draft };
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { ClosedDraftState } = await import("./ClosedDraftState");
const { WhereTo } = await import("./WhereTo");

const client = new Client({
  url: "http://localhost/api/graphql",
  exchanges: [fetchExchange],
  requestPolicy: "network-only",
  preferGetMethod: false,
});

let root: ReturnType<typeof createRoot>;
const flush = async (ms = 20) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
};
const render = async (node: React.ReactNode) => {
  await act(async () =>
    root.render(<Provider value={client}>{node}</Provider>),
  );
  await flush();
};
const named = (words: RegExp) =>
  [
    ...document.querySelectorAll<HTMLElement>('button, a, [role="option"]'),
  ].find((el) => words.test(el.textContent ?? ""));
const tap = async (words: RegExp) => {
  const el = named(words);
  assert.ok(el, `no ${words}`);
  await act(async () => el.click());
  await flush();
};
const writes = () => sent.filter(({ query }) => query.includes("mutation"));

beforeEach(() => {
  const at = document.createElement("div");
  document.body.appendChild(at);
  root = createRoot(at);
  sent = [];
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const closed = (cellars = [HOME]) => (
  <ClosedDraftState
    closed={{ how: "finished", onboardingId: DRAFT }}
    cellars={cellars}
    onReopened={() => {}}
  />
);

describe("a finished draft whose bottles aren't in a cellar", () => {
  test("VH-7: with one cellar, the control still opens and offers none", async () => {
    await render(closed());
    await tap(/^Add to Home Cellar$/);
    await tap(/Don’t add to a cellar/);
    assert.ok(named(/^Not going in a cellar$/));
    assert.equal(named(/^Add 2 bottles$/), undefined);
    assert.equal(named(/^Done$/)?.getAttribute("href"), "/to-finish");
    assert.deepEqual(writes(), []);
  });

  test("a cellar picked after none gets its bottles, and a refusal says so", async () => {
    await render(closed([HOME, LAKE]));
    await tap(/^Add to Home Cellar$/);
    await tap(/Don’t add to a cellar/);
    await tap(/^Not going in a cellar$/);
    await tap(/^Lake House/);
    await tap(/^Add 2 bottles$/);
    assert.deepEqual(
      writes().map(({ variables }) => {
        const { cellarId, quantity } = variables.input as Record<
          string,
          unknown
        >;
        return { cellarId, quantity };
      }),
      [{ cellarId: "lake", quantity: 2 }],
    );
    assert.ok(document.querySelector('[role="alert"]')?.textContent);
    assert.ok(named(/^Add to Lake House$/), "still there to change");
  });
});

describe("WhereTo on the failed add", () => {
  test("VH-7: the one other cellar is a button, with no cellar beside it", async () => {
    const picked: (string | null)[] = [];
    await render(
      <WhereTo
        cellars={[LAKE]}
        value="home"
        onValueChange={(id) => picked.push(id)}
      />,
    );
    await tap(/^Add to Lake House$/);
    await tap(/^Don’t add to a cellar$/);
    assert.deepEqual(picked, ["lake", null]);
  });

  test("a refused cellar isn't shown as where it goes", async () => {
    await render(
      <WhereTo cellars={[HOME, LAKE]} value="gone" onValueChange={() => {}} />,
    );
    assert.ok(named(/^Pick a cellar$/));
  });
});

describe("VN-5: finished a moment ago in another browser", () => {
  const settled = draft;
  afterEach(() => {
    draft = settled;
  });

  test("it asks again for a few seconds before it says they aren't in a cellar", async () => {
    draft = { ...settled, updatedAt: new Date().toISOString() };
    await render(closed());
    const said = () => document.body.textContent ?? "";
    assert.match(said(), /finished a moment ago/);
    assert.equal(named(/^Add 2 bottles$/), undefined, "no offer to add them");
    const asked = sent.length;
    await flush(1_200);
    assert.ok(sent.length > asked, "asked again");
    assert.match(said(), /finished a moment ago/);
    for (let i = 0; i < 5; i += 1) await flush(1_100);
    assert.ok(named(/^Add 2 bottles$/), said());
    assert.deepEqual(writes(), []);
  });
});
