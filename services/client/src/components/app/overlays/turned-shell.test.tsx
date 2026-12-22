/**
 * VQ-1, the shell's half: `/add` opened as the phone's camera is left alone
 * when the phone is turned past `md`, while a visit made at a desktop width
 * still becomes the Add dialog; and an Add dialog stays when its window
 * narrows.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
delete (Element.prototype as { animate?: unknown }).animate;

let path = "/add";
let went: string[] = [];
const router = {
  push: (href: string) => went.push(`push ${href}`),
  replace: (href: string) => went.push(`replace ${href}`),
  back: () => went.push("back"),
  refresh: () => {},
  prefetch: () => {},
};
mock.module("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => path,
  useParams: () => ({}),
  useSearchParams: () => new URLSearchParams(),
  useServerInsertedHTML: () => {},
}));
const realAuth = { ...(await import("@/lib/api/auth-client")) };
mock.module("@/lib/api/auth-client", () => ({
  ...realAuth,
  useSession: () => ({ session: { user: { id: "me" } }, status: "ready" }),
}));
globalThis.fetch = (async () =>
  new Response(JSON.stringify({ data: {} }), {
    headers: { "content-type": "application/json" },
  })) as unknown as typeof fetch;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { AppShell } = await import("../AppShell");
const { PhoneOnly } =
  await import("@/app/(authenticated)/add/(index)/PhoneOnly");
const { resetLayers } = await import("./layers");

const width = (px: number) => {
  // happy-dom takes every query for unmatched until its first resize.
  window.dispatchEvent(new Event("resize"));
  (
    window as unknown as {
      happyDOM: { setViewport: (size: { width: number }) => void };
    }
  ).happyDOM.setViewport({ width: px });
};
const settle = () => act(() => new Promise((r) => setTimeout(r, 30)));
const client = new Client({
  url: "http://localhost/api/graphql",
  exchanges: [fetchExchange],
  preferGetMethod: false,
});

let root: ReturnType<typeof createRoot>;
/** Shows `at`; `/add` is its page, any other a plain one. */
const visit = async (at: string) => {
  path = at;
  await act(async () =>
    root.render(
      <Provider value={client}>
        <AppShell>
          {at === "/add" ? (
            <PhoneOnly>
              <input aria-label="Name" />
            </PhoneOnly>
          ) : (
            <button type="button">Home</button>
          )}
        </AppShell>
      </Provider>,
    ),
  );
  await settle();
};
const turn = async (px: number) => {
  await act(async () => width(px));
  await settle();
};
const camera = () => document.querySelector('[aria-label="Name"]') !== null;
const dialog = () => document.querySelector('[data-slot="add-dialog"]');

beforeEach(() => {
  went = [];
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  resetLayers();
});

test("turned to 932 and back, the shell leaves the camera and its form", async () => {
  width(430);
  await visit("/add");
  for (const px of [932, 430]) {
    await turn(px);
    assert.ok(camera(), String(px));
    assert.equal(dialog(), null);
    assert.deepEqual(went, []);
  }
});

test("the next visit, made wide, is the dialog", async () => {
  width(430);
  await visit("/add");
  await turn(932);
  await visit("/");
  assert.deepEqual(went, []);
  await visit("/add");
  assert.equal(camera(), false);
  assert.equal(went.length, 1);
  await visit("/");
  assert.ok(dialog());
});

test("a cold load at 1440 is the dialog", async () => {
  width(1440);
  await visit("/add");
  assert.equal(camera(), false);
  assert.deepEqual(went, ["replace /"]);
});

test("an open Add dialog stays as its window narrows, and closes", async () => {
  width(1440);
  await visit("/");
  await act(async () => {
    document
      .querySelector("main button")
      ?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "n", bubbles: true }),
      );
  });
  await settle();
  const open = dialog();
  assert.ok(open);
  await turn(820);
  assert.equal(dialog(), open);
  await act(async () =>
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Close"]')
      ?.click(),
  );
  await settle();
  assert.equal(dialog(), null);
});
