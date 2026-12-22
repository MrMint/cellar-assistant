/**
 * Check in's kept draft is one person's (R-23), is kept once the session
 * answers, and goes when it is sent, whatever the session read says (R-25).
 * The real sheet over a stubbed `fetch`.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/wines/w1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, back: () => {} }),
  usePathname: () => "/wines/w1",
  useSearchParams: () => new URLSearchParams(),
}));
const viewer = { id: "a" as string | null };
const realAuth = { ...(await import("@/lib/api/auth-client")) };
mock.module("@/lib/api/auth-client", () => ({
  ...realAuth,
  useSession: () => ({
    session: viewer.id === null ? null : { user: { id: viewer.id } },
    status: "ready",
  }),
}));
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

const LOGGED = {
  __typename: "LoggedDrinkPayload",
  drinkerCount: 1,
  entryIds: ["l1"],
  entry: { __typename: "ItemCheckIn", id: "l1" },
};
let logged: object = LOGGED;
/** Runs while the check-in is on its way. */
let meanwhile: () => Promise<void> = async () => {};
globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  const isLog = String(init?.body ?? "").includes("mutation LogDrink");
  if (isLog) await meanwhile();
  return new Response(
    JSON.stringify({ data: isLog ? { logDrink: logged } : {} }),
    { headers: { "content-type": "application/json" } },
  );
}) as typeof fetch;

const { act, Activity } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { forgetKeptDrafts } = await import("@/lib/drafts/use-kept-draft");
const { LogDrinkSheet } = await import("./LogDrinkSheet");
const { readKeptDraft } = await import("./kept-draft");

const client = new Client({
  url: "http://localhost/api/graphql",
  exchanges: [fetchExchange],
  preferGetMethod: false,
});
let root: ReturnType<typeof createRoot>;
let saved = 0;
const opens: boolean[] = [];

const render = async (open: boolean, visible = true) => {
  await act(async () =>
    root.render(
      <Provider value={client}>
        <Activity mode={visible ? "visible" : "hidden"}>
          <LogDrinkSheet
            open={open}
            onOpenChange={(next) => opens.push(next)}
            subject={{ itemType: "WINE", itemId: "w1", itemName: "Barolo" }}
            onSaved={() => {
              saved += 1;
            }}
          />
        </Activity>
      </Provider>,
    ),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
};
const note = () => {
  const field = document.querySelector("textarea");
  assert.ok(field, "no note");
  return field;
};
const write = (text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(note()),
      "value",
    )?.set?.call(note(), text);
    note().dispatchEvent(new Event("input", { bubbles: true }));
  });
const send = () =>
  act(async () => {
    const button = [...document.querySelectorAll("button")].findLast(
      (each) => each.textContent?.trim() === "Check in",
    );
    assert.ok(button, "no Check in");
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 60));
  });

beforeEach(() => {
  viewer.id = "a";
  logged = LOGGED;
  meanwhile = async () => {};
  saved = 0;
  opens.length = 0;
  sessionStorage.clear();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

test("R-23: the next person on a page kept hidden never gets the last one's note", async () => {
  await render(true);
  await write("A's note");
  await render(false);
  await render(false, false);
  forgetKeptDrafts();
  viewer.id = null;
  await render(false, false);
  await render(true);
  assert.equal(note().value, "", "signed out, it is nobody's to read");
  await render(false, false);
  viewer.id = "b";
  await render(false, false);
  await render(true);
  assert.equal(note().value, "");
  await write("B's note");
  assert.equal(readKeptDraft("b", "w1")?.note, "B's note");
});

test("R-23: somebody else signing in over an open sheet gets an untouched one", async () => {
  await render(true);
  await write("A's note");
  viewer.id = null;
  await render(true);
  assert.equal(note().value, "A's note", "a lapsed session keeps it");
  viewer.id = "b";
  await render(true);
  assert.equal(note().value, "");
  assert.equal(readKeptDraft("b", "w1"), null);
  assert.equal(readKeptDraft("a", "w1")?.note, "A's note");
});

test("R-25: a check-in sent while the session read fails is not a draft again", async () => {
  await render(true);
  await write("Sent once");
  viewer.id = null;
  await render(true);
  await send();
  assert.equal(saved, 1);
  assert.equal(readKeptDraft("a", "w1"), null);
  viewer.id = "a";
  await render(false);
  await render(true);
  assert.equal(note().value, "");
});

test("a refused check-in keeps its draft", async () => {
  logged = {
    __typename: "ForbiddenError",
    code: "FORBIDDEN",
    message: "That bottle isn't in a cellar of yours.",
  };
  await render(true);
  await write("Try again");
  await send();
  assert.equal(saved, 0);
  assert.deepEqual(opens, []);
  assert.equal(note().value, "Try again");
  assert.equal(readKeptDraft("a", "w1")?.note, "Try again");
});

test("what is written before the session answers is kept, and goes when sent", async () => {
  viewer.id = null;
  await render(true);
  await write("Early");
  viewer.id = "a";
  await render(true);
  assert.equal(readKeptDraft("a", "w1")?.note, "Early");
  await render(false);

  // Untouched, the sheet opens on the draft once it knows whose.
  await act(async () => root.unmount());
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  viewer.id = null;
  await render(true);
  assert.equal(note().value, "");
  viewer.id = "a";
  await render(true);
  assert.equal(note().value, "Early");

  // Sent before the session answered, landing after it.
  await act(async () => root.unmount());
  sessionStorage.clear();
  root = createRoot(host);
  viewer.id = null;
  await render(true);
  await write("On its way");
  let land = () => {};
  meanwhile = () =>
    new Promise((resolve) => {
      land = resolve;
    });
  await send();
  viewer.id = "a";
  await render(true);
  assert.equal(readKeptDraft("a", "w1")?.note, "On its way");
  await act(async () => {
    land();
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
  assert.equal(saved, 1);
  assert.equal(readKeptDraft("a", "w1"), null);
});
