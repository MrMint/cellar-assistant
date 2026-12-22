/**
 * Add to a list against a stand-in API (happy-dom, urql over a stubbed
 * `fetch`), H-51: it starts from the band the thing already has on one of
 * your lists, and its Undo reads the surface that opened it again.
 */
import { spyOn } from "bun:test";
import assert from "node:assert/strict";
import { after, afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (!GlobalRegistrator.isRegistered) {
  GlobalRegistrator.register({ url: "http://localhost/places/p1" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = false;

type Toast = { message: string; undo?: () => void };
let toasts: Toast[] = [];
const notifyModule = await import("@/components/app/notify");
const notifySpy = spyOn(notifyModule, "notify").mockImplementation(
  (message: string, options?: { undo?: () => void }) => {
    toasts.push({ message, undo: options?.undo });
    return message;
  },
);
after(() => notifySpy.mockRestore());

const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { AppRouterContext } =
  await import("next/dist/shared/lib/app-router-context.shared-runtime");
const { PaneRefreshProvider } =
  await import("@/components/item/parts/pane-refresh");
const { AddToTierListModal } = await import("./AddToTierListModal");

const calls: { name: string; variables: Record<string, unknown> }[] = [];
let entries: { id: string; band: number; tierListId: string }[] = [];
/** Operations with no connection. */
const failing = new Set<string>();
let paneReads = 0;
let undone = 0;

const LISTS = [
  { id: "l1", name: "Wine bars", createdById: "me" },
  { id: "l2", name: "Date night", createdById: "me" },
  { id: "l3", name: "Patios", createdById: "me" },
];
const answers: Record<string, () => unknown> = {
  GetTierListsForPlace: () => ({
    place: {
      __typename: "Place",
      id: "p1",
      myInteraction: { id: "i1", rating: 5 },
      tierListEntries: { edges: entries.map((node) => ({ node })) },
    },
  }),
  MyListOptionsPage: () => ({
    me: { id: "me" },
    myTierLists: {
      __typename: "TierListConnection",
      pageInfo: { hasNextPage: false, endCursor: null },
      edges: LISTS.map((list) => ({
        node: {
          __typename: "TierList",
          ...list,
          listType: "place",
          itemCount: 0,
          bands: { edges: [] },
        },
      })),
    },
  }),
  AddItemToTierList: () => ({
    addTierListItem: {
      __typename: "TierListItem",
      id: "e9",
      band: 3,
      position: 0,
      entryType: "PLACE",
      tierList: {
        id: "l3",
        editHistory: { undo: { seq: 9, kind: "ADD", entryId: "p1" } },
      },
    },
  }),
  UndoTierListEdit: () => ({
    undoTierListEdit: {
      __typename: "TierListHistoryStep",
      applied: { __typename: "TierListRecordedEdit", seq: 9 },
      history: { __typename: "TierListEditHistory" },
    },
  }),
};
const answer = (async (_url: unknown, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body));
  calls.push({ name: body.operationName, variables: body.variables });
  if (failing.has(body.operationName)) throw new TypeError("Failed to fetch");
  return new Response(
    JSON.stringify({ data: answers[body.operationName]?.() ?? {} }),
    { headers: { "content-type": "application/json" } },
  );
}) as typeof fetch;

const text = () => document.body.textContent ?? "";
const waitFor = async (found: () => unknown, what: string) => {
  const deadline = Date.now() + 4_000;
  while (!found()) {
    if (Date.now() > deadline) assert.fail(`${what}: ${text()}`);
    await new Promise((r) => setTimeout(r, 10));
  }
};

let root: ReturnType<typeof createRoot>;
const open = () => {
  const client = new Client({
    url: "http://test.invalid/graphql",
    preferGetMethod: false,
    exchanges: [fetchExchange],
    fetch: answer,
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  root.render(
    <AppRouterContext.Provider value={{ refresh: () => {} } as never}>
      <Provider value={client}>
        <PaneRefreshProvider value={() => (paneReads += 1)}>
          <AddToTierListModal
            open
            onClose={() => {}}
            onUndone={() => (undone += 1)}
            entityId="p1"
            entityType="place"
            entityName="Larkspur"
          />
        </PaneRefreshProvider>
      </Provider>
    </AppRouterContext.Provider>,
  );
};

beforeEach(() => {
  failing.clear();
  calls.length = 0;
  toasts = [];
  entries = [];
  paneReads = 0;
  undone = 0;
});
afterEach(async () => {
  root.unmount();
  await new Promise((r) => setTimeout(r, 20));
  document.body.innerHTML = "";
});

const addToPatios = async () => {
  await waitFor(() => /Patios/.test(text()), "the lists");
  [...document.querySelectorAll<HTMLElement>("button")]
    .find((b) => b.textContent?.startsWith("Patios"))
    ?.click();
  await waitFor(() => toasts.length > 0, "the toast");
};

const addedInput = () => {
  const added = calls.find((call) => call.name === "AddItemToTierList");
  assert.ok(added, "the add was sent");
  return added.variables.input as { band: number };
};

test("H-51: starts from the best band it has on your lists, not your rating's", async () => {
  entries = [
    { id: "e1", band: 2, tierListId: "l1" },
    { id: "e2", band: 3, tierListId: "l2" },
    // Someone else's list says nothing about yours.
    { id: "e3", band: 4, tierListId: "theirs" },
  ];
  open();
  await waitFor(() => /as on Date night/.test(text()), "the band's source");
  await addToPatios();
  const { band } = addedInput();
  assert.equal(band, 3);
});

test("on none of your lists, your rating's band still starts it", async () => {
  open();
  await waitFor(() => /from your rating/.test(text()), "the band's source");
  await addToPatios();
  const { band } = addedInput();
  assert.equal(band, 5);
});

test("H-51: Undo reads the pane and the page that opened it again", async () => {
  open();
  await addToPatios();
  assert.equal(paneReads, 1, "the add");
  assert.equal(undone, 0);
  toasts[0]?.undo?.();
  await waitFor(() => undone === 1, "the undo");
  assert.equal(paneReads, 2, "the undo");
});

const goes = (online: boolean) => {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => online,
  });
  window.dispatchEvent(new Event(online ? "online" : "offline"));
};

for (const read of ["MyListOptionsPage", "GetTierListsForPlace"]) {
  test(`VI-3: ${read} failed: it says so, offers no list, and is asked once more on reconnect`, async () => {
    goes(false);
    try {
      failing.add(read);
      open();
      await waitFor(
        () => /Couldn’t load your lists/.test(text()),
        "the failed read",
      );
      assert.doesNotMatch(text(), /New .* list|Patios|Not rated yet/);
      const asked = () => calls.filter((call) => call.name === read).length;
      assert.equal(asked(), 1);
      failing.clear();
      goes(true);
      await waitFor(() => /Patios/.test(text()), "the lists");
      await new Promise((r) => setTimeout(r, 60));
      assert.equal(asked(), 2);
    } finally {
      goes(true);
    }
  });
}

test("VI-3: Try again asks by hand, and a server that keeps failing is not asked in a loop", async () => {
  failing.add("MyListOptionsPage");
  open();
  const asked = () =>
    calls.filter((call) => call.name === "MyListOptionsPage").length;
  await waitFor(() => asked() === 2, "the one retry");
  await waitFor(() => /Couldn’t load your lists/.test(text()), "the words");
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(asked(), 2);
  failing.clear();
  [...document.querySelectorAll("button")]
    .find((b) => b.textContent === "Try again")
    ?.click();
  await waitFor(() => /Patios/.test(text()), "the lists");
});
