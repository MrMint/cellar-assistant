/**
 * XB-4: your own private list, opened after the session ended, says you are
 * signed out and offers Sign in. Signed in, it stays "gone, or not shared
 * with you", with no hint that the list exists.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/tier-lists/l-1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let session: () => Promise<{ data: unknown; error: unknown }>;
mock.module("@/lib/api/auth-client", () => ({
  authClient: { getSession: () => session() },
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { SharedNotFound } = await import("./SharedNotFound");

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const words = async () => {
  await act(async () => root.render(<SharedNotFound />));
  await act(() => new Promise((r) => setTimeout(r, 10)));
  const main = host.querySelector("main");
  return {
    text: main?.textContent ?? "",
    signIn: main?.querySelector("a")?.getAttribute("href") ?? null,
  };
};

test("with no session it says so, and Sign in comes back here", async () => {
  session = async () => ({ data: null, error: null });
  const { text, signIn } = await words();
  assert.match(text, /Can’t open this list/);
  assert.match(text, /You’re signed out\. If this list is yours/);
  assert.equal(
    new URL(signIn ?? "", "http://localhost").searchParams.get("returnTo"),
    "/tier-lists/l-1",
  );
});

for (const [who, answer] of [
  [
    "signed in",
    async () => ({ data: { user: { id: "someone" } }, error: null }),
  ],
  [
    "a session that couldn't be read",
    async () => ({ data: null, error: { status: 500 } }),
  ],
  ["no connection", () => Promise.reject(new Error("offline"))],
] as const) {
  test(`${who}: today's words, and no Sign in under them`, async () => {
    session = answer;
    const { text, signIn } = await words();
    assert.match(text, /It’s gone, or it isn’t shared with you\./);
    assert.doesNotMatch(text, /signed out|yours/);
    assert.equal(signIn, null);
  });
}
