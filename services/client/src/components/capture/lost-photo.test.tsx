/** R-513 (LB43): a photo lost with the page is said on the next visit, once. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** The browser's locks: a page that closes lets go of its own. */
let held: Set<string>;
const useLocks = (value: unknown) =>
  Object.defineProperty(navigator, "locks", { configurable: true, value });
const closePage = () => held.clear();

let viewer: string | null = "ana";
let asked = 0;
mock.module("@/lib/api/auth-client", () => ({
  useSession: () => {
    asked += 1;
    return { session: viewer === null ? null : { user: { id: viewer } } };
  },
}));
const said: string[] = [];
mock.module("@/components/app/notify", () => ({
  notify: (words: string) => said.push(words),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { markPhotos } = await import("./lost-photo");
const { UnsavedPhotoNotice } = await import("./UnsavedPhotoNotice");

const tick = () => new Promise((resolve) => setTimeout(resolve));
const visit = async () => {
  const root = createRoot(document.createElement("div"));
  await act(async () => {
    root.render(<UnsavedPhotoNotice />);
    await tick();
  });
  await act(async () => root.unmount());
};

beforeEach(() => {
  held = new Set();
  useLocks({
    request: async (name: string, run: () => Promise<void>) => {
      await Promise.resolve();
      held.add(name);
      await run();
      held.delete(name);
    },
    query: async () => ({ held: Array.from(held, (name) => ({ name })) }),
  });
});
afterEach(() => {
  localStorage.clear();
  said.length = 0;
  viewer = "ana";
  asked = 0;
});

test("closed while it was on its way: the next visit says so, once", async () => {
  markPhotos("ana");
  await tick();
  closePage();
  await visit();
  assert.deepEqual(said, ["A photo wasn’t saved"]);
  await visit();
  assert.equal(said.length, 1);
});

test("one that landed leaves nothing, and the session isn't asked for", async () => {
  markPhotos("ana")();
  const land = markPhotos("ana");
  await tick();
  land();
  await tick();
  closePage();
  await visit();
  assert.deepEqual(said, []);
  assert.equal(asked, 0);
  assert.equal(localStorage.length, 0);
});

test("one still on its way in another tab isn't lost", async () => {
  const land = markPhotos("ana");
  await tick();
  await visit();
  assert.deepEqual(said, []);
  land();
});

test("another account hears nothing, and the first still does", async () => {
  markPhotos("ana", 2);
  await tick();
  closePage();
  viewer = "bo";
  await visit();
  assert.deepEqual(said, []);
  viewer = "ana";
  await visit();
  assert.deepEqual(said, ["2 photos weren’t saved"]);
});

test("a browser with no locks marks nothing", async () => {
  useLocks(undefined);
  markPhotos("ana");
  await tick();
  assert.equal(localStorage.length, 0);
  await visit();
  assert.deepEqual(said, []);
});
