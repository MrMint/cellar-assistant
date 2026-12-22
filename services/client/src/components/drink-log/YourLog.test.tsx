/**
 * "Your log" (D8) in a DOM (happy-dom): an empty log offers exactly one
 * action; an entry reads as its date, this glass's score, the note, its
 * flavours, and who with and where on one line; only an entry the viewer may
 * change gets the row's ⋯. Answered by an `ssrExchange` keyed on the exact
 * query and variables the section sends.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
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

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { Client, Provider, createRequest, fetchExchange, ssrExchange } =
  await import("urql");
const { YourLog } = await import("./YourLog");
const { ItemFriendsCheckInsQuery } =
  await import("@/components/item/fragments");
const { ItemDrinkLogQuery } = await import("./queries");
const { useOverlayLayer, resetLayers } =
  await import("@/components/app/overlays/layers");

const entry = (over: Record<string, unknown>) => ({
  __typename: "ItemCheckIn",
  id: "l1",
  createdAt: "2026-10-01T19:00:00.000Z",
  score: 4.5,
  note: "Dark cherry, a little smoke",
  tags: ["cherry", "smoky"],
  isMine: true,
  canRemove: true,
  fromCellar: false,
  companionIds: ["u2"],
  user: {
    __typename: "UserProfile",
    id: "u1",
    displayName: "Me",
    avatarUrl: null,
  },
  companions: {
    __typename: "UserProfileConnection",
    edges: [
      {
        __typename: "UserProfileEdge",
        node: {
          __typename: "UserProfile",
          id: "u2",
          displayName: "Sam",
          avatarUrl: null,
        },
      },
    ],
  },
  place: {
    __typename: "Place",
    id: "p1",
    name: "corner",
    displayName: "The Corner Bar",
  },
  photo: null,
  ...over,
});

/** F-119: the Friends' check-ins read — friends, who you are, every entry. */
type FriendsAnswer = { friendIds: string[]; nodes: unknown[] };

const answering = (nodes: unknown[], friends?: FriendsAnswer) => {
  const { key } = createRequest(ItemDrinkLogQuery, {
    type: "WINE",
    itemId: "w1",
    first: 20,
  });
  const friendsKey = createRequest(ItemFriendsCheckInsQuery, {
    type: "WINE",
    itemId: "w1",
  }).key;
  const friendsState =
    friends === undefined
      ? {}
      : {
          [friendsKey]: {
            data: JSON.stringify({
              me: { __typename: "UserProfile", id: "u1" },
              myFriends: {
                __typename: "FriendConnection",
                edges: friends.friendIds.map((id) => ({
                  __typename: "FriendEdge",
                  node: {
                    __typename: "Friend",
                    user: { __typename: "UserProfile", id },
                  },
                })),
              },
              item: {
                __typename: "QueryItemSuccess",
                data: {
                  __typename: "Wine",
                  id: "w1",
                  checkIns: {
                    __typename: "ItemCheckInConnection",
                    edges: friends.nodes.map((node) => ({
                      __typename: "ItemCheckInEdge",
                      node,
                    })),
                  },
                },
              },
            }),
          },
        };
  return new Client({
    url: "http://test.invalid/graphql",
    exchanges: [
      ssrExchange({
        isClient: true,
        initialState: {
          ...friendsState,
          [key]: {
            data: JSON.stringify({
              item: {
                __typename: "QueryItemSuccess",
                data: {
                  __typename: "Wine",
                  id: "w1",
                  checkIns: {
                    __typename: "ItemCheckInConnection",
                    totalCount: nodes.length,
                    edges: nodes.map((node) => ({
                      __typename: "ItemCheckInEdge",
                      node,
                    })),
                  },
                },
              },
            }),
          },
        },
      }),
    ],
  });
};

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const mount = async (nodes: unknown[], friends?: FriendsAnswer) => {
  await act(async () =>
    root.render(
      <Provider value={answering(nodes, friends)}>
        <YourLog
          subject={{ itemType: "WINE", itemId: "w1", itemName: "Barolo" }}
        />
      </Provider>,
    ),
  );
  await act(async () => {
    await new Promise((r) => setTimeout(r, 10));
  });
};

const buttons = (name: string) =>
  [...container.querySelectorAll("button")].filter(
    (b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name,
  );

const editButtons = () =>
  [...container.querySelectorAll("button")].filter((b) =>
    /\. Edit or delete$/.test(b.getAttribute("aria-label") ?? ""),
  );

describe("YourLog", () => {
  test("empty: one line, one action", async () => {
    await mount([]);
    assert.match(container.textContent ?? "", /Your log/);
    assert.match(container.textContent ?? "", /Nothing logged yet/);
    assert.equal(buttons("Check in").length, 1);
    assert.equal(buttons("Log a drink").length, 0);
  });

  test("a row: stars and score over the note, then date · with who · where (ITM-72)", async () => {
    await mount([entry({})]);
    const row = container.querySelector('[data-slot="drink-log-entry"]');
    assert.ok(row);
    const text = row.textContent ?? "";
    assert.ok(row.querySelector('[data-slot="stars"][data-tone="owner"]'));
    assert.match(text, /4\.5/);
    assert.doesNotMatch(text, /Rated/, "a note says what the score was for");
    assert.match(text, /Dark cherry, a little smoke/);
    assert.match(text, /with Sam · The Corner Bar/);
    assert.doesNotMatch(text, /· at /, "no 'at' before the place");
    assert.equal(editButtons().length, 1, "the row is its own button");
    assert.match(
      editButtons()[0]?.getAttribute("aria-label") ?? "",
      /^4\.5 stars, .*Sam, The Corner Bar\. Edit or delete$/,
    );
    // ITM-72: no verb in the heading; Check in is the page's.
    assert.equal(buttons("Log a drink").length, 0);
    assert.equal(buttons("Check in").length, 0);
    // ITM-56: a tonal block, no outline.
    assert.equal(
      container.querySelector('[data-slot="your-log"] .border-edge'),
      null,
    );
  });

  test("a score with nothing else said reads Rated; nothing scored reads Checked in (A13)", async () => {
    const bare = {
      note: null,
      tags: [],
      companionIds: [],
      companions: { __typename: "UserProfileConnection", edges: [] },
      place: null,
    };
    await mount([
      entry({ id: "a", ...bare }),
      entry({ id: "b", score: null, note: null }),
      // Cellars-Pour `your-log`: a place (or company, tags, a photo) is
      // something said, so the row is its stars, not "Rated".
      entry({
        id: "c",
        ...bare,
        place: {
          __typename: "Place",
          id: "p1",
          name: "corner",
          displayName: "The Corner Bar",
        },
      }),
    ]);
    const rows = [
      ...container.querySelectorAll('[data-slot="drink-log-entry"]'),
    ].map((row) => row.textContent ?? "");
    assert.match(rows[0] ?? "", /^Rated.*4\.5/);
    assert.match(rows[1] ?? "", /^Checked in/);
    assert.doesNotMatch(rows[2] ?? "", /Rated/);
  });

  test("the latest three, then All n check-ins (ITM-56)", async () => {
    await mount(
      ["a", "b", "c", "d", "e"].map((id) => entry({ id, note: `note ${id}` })),
    );
    const count = () =>
      container.querySelectorAll('[data-slot="drink-log-entry"]').length;
    assert.equal(count(), 3);
    const more = buttons("All 5 check-ins")[0];
    assert.ok(more);
    await act(async () => more.click());
    assert.equal(count(), 5);
    assert.equal(buttons("All 5 check-ins").length, 0);
    // VD-7: the button is gone, so focus is on the first of the new ones.
    const fourth = container.querySelectorAll(
      '[data-slot="drink-log-entry"]',
    )[3];
    assert.match(fourth?.textContent ?? "", /note d/);
    assert.ok(fourth?.contains(document.activeElement));
  });

  test("an entry the viewer may neither edit nor remove is not a button", async () => {
    await mount([entry({ isMine: false, canRemove: false })]);
    assert.equal(editButtons().length, 0);
  });
});

/**
 * F-167 (CE-2, H-11): Your log's ⋯ → Edit closes one sheet and opens the
 * next in the same commit, and a row that navigates leaves from inside a
 * sheet. Neither may leave a dead history entry behind. A fake history
 * with an asynchronous Back, as browsers have.
 */
type Entry = { state: unknown; url: string };
const fakeHistory = () => {
  const entries: Entry[] = [{ state: null, url: "/wines/w1" }];
  let index = 0;
  const h = window.history;
  const define = (name: string, value: unknown) =>
    Object.defineProperty(h, name, {
      configurable: true,
      writable: true,
      value,
    });
  Object.defineProperty(h, "state", {
    configurable: true,
    get: () => entries[index]?.state ?? null,
  });
  define("pushState", (state: unknown, _t: string, url?: string) => {
    entries.splice(index + 1);
    entries.push({ state, url: url ?? entries[index]?.url ?? "" });
    index += 1;
  });
  define("replaceState", (state: unknown, _t: string, url?: string) => {
    entries[index] = { state, url: url ?? entries[index]?.url ?? "" };
  });
  define("back", () => {
    setTimeout(() => {
      if (index === 0) return;
      index -= 1;
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, 1);
  });
  return {
    get index() {
      return index;
    },
    get length() {
      return entries.length;
    },
  };
};

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });

function TwoSheets({ a, b }: { a: boolean; b: boolean }) {
  useOverlayLayer(a, () => {});
  useOverlayLayer(b, () => {});
  return null;
}

describe("Friends' check-ins (F-119, O-8)", () => {
  const friendEntry = (id: string, userId: string, name: string, over = {}) =>
    entry({
      id,
      isMine: false,
      canRemove: false,
      userId,
      createdById: userId,
      user: {
        __typename: "UserProfile",
        id: userId,
        displayName: name,
        avatarUrl: null,
      },
      companionIds: [],
      companions: { __typename: "UserProfileConnection", edges: [] },
      note: null,
      place: null,
      ...over,
    });

  test("one collapsed row under Your log; it opens to friends' entries only", async () => {
    await mount([entry({ id: "mine" })], {
      friendIds: ["u-ana", "u-ben"],
      nodes: [
        friendEntry("f1", "u-ana", "Ana Ruiz", {
          score: 4,
          companionIds: ["u1"],
          place: {
            __typename: "Place",
            id: "p2",
            name: "shop",
            displayName: "Bottle Shop",
          },
        }),
        entry({ id: "mine-too" }),
        // A stranger's entry, seen only through a cellar: never listed.
        friendEntry("s1", "u-zed", "Zed Stranger", { fromCellar: true }),
        friendEntry("f2", "u-ben", "Ben", { score: null }),
      ],
    });
    const log = container.querySelector('[data-slot="your-log"]');
    const row = log?.querySelector('[data-slot="friends-log"] button');
    assert.ok(row, "no Friends' check-ins row in Your log");
    assert.equal(row.getAttribute("aria-expanded"), "false");
    assert.equal(
      row.getAttribute("aria-label"),
      "Friends’ check-ins: Ana Ruiz, Ben, 2 check-ins",
    );
    assert.match(row.textContent ?? "", /Friends’ check-ins/);
    assert.doesNotMatch(container.textContent ?? "", /Zed/);
    await act(async () => (row as HTMLButtonElement).click());
    assert.equal(row.getAttribute("aria-expanded"), "true");
    const rows = [
      ...container.querySelectorAll('[data-slot="friends-log"] li'),
    ].map((li) => li.textContent ?? "");
    assert.equal(rows.length, 2);
    assert.match(rows[0] ?? "", /Ana Ruiz★ 4\.0.*with you · Bottle Shop/);
    assert.match(rows[1] ?? "", /^BBen/);
    assert.doesNotMatch(rows[1] ?? "", /★/);
    // The friend's stars are ink-2, never the owner's gold.
    assert.equal(
      container.querySelector('[data-slot="friends-log"] [data-tone="owner"]'),
      null,
    );
  });

  test("no friend has checked in: no row", async () => {
    await mount([entry({ id: "mine" })], {
      friendIds: ["u-ana"],
      nodes: [entry({ id: "mine" })],
    });
    assert.equal(container.querySelector('[data-slot="friends-log"]'), null);
  });
});

describe("sheet history (F-167)", () => {
  test("⋯ → Edit → Cancel leaves no dead entry: Back then leaves the page", async () => {
    resetLayers();
    const history = fakeHistory();
    await act(async () => root.render(<TwoSheets a b={false} />));
    assert.equal(history.index, 1, "the menu sheet pushed its entry");
    // Edit: the menu closes and the edit sheet opens in one commit.
    await act(async () => root.render(<TwoSheets a={false} b />));
    await settle();
    assert.equal(history.index, 1, "one entry, the edit sheet's");
    assert.equal(
      (window.history.state as Record<string, unknown> | null)?.caOverlay !==
        undefined,
      true,
      "the current entry is the open sheet's",
    );
    // Cancel: the edit sheet closes and takes its entry back off.
    await act(async () => root.render(<TwoSheets a={false} b={false} />));
    await settle();
    assert.equal(history.index, 0, "back at the page's own entry");
  });

  test("a row that navigates from a sheet leaves no entry behind", async () => {
    resetLayers();
    const history = fakeHistory();
    await act(async () => root.render(<TwoSheets a b={false} />));
    // The row's navigation: the router pushes the next page.
    window.history.pushState({ __NA: true }, "", "/places/p1");
    await act(async () => root.render(<TwoSheets a={false} b={false} />));
    await settle();
    assert.equal(history.length, 2, "the page, then the place: no sheet entry");
    assert.equal(history.index, 1);
  });
});

test("VI-3: a log that couldn't be read is asked once more, then by hand", async () => {
  let asked = 0;
  let works = false;
  const client = new Client({
    url: "http://test.invalid/graphql",
    preferGetMethod: false,
    exchanges: [fetchExchange],
    fetch: (async (_url: unknown, init?: RequestInit) => {
      const { operationName } = JSON.parse(String(init?.body));
      if (operationName === "ItemDrinkLog") asked += 1;
      if (!works) throw new TypeError("Failed to fetch");
      const item = {
        __typename: "QueryItemSuccess",
        data: {
          __typename: "Wine",
          id: "w1",
          checkIns: { totalCount: 0, edges: [] },
        },
      };
      return new Response(JSON.stringify({ data: { item } }), {
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch,
  });
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
  await act(async () =>
    root.render(
      <Provider value={client}>
        <YourLog
          subject={{ itemType: "WINE", itemId: "w1", itemName: "Barolo" }}
        />
      </Provider>,
    ),
  );
  await settle();
  assert.equal(asked, 2, "one retry, no loop");
  works = true;
  await act(async () => buttons("Try again")[0]?.click());
  await settle();
  assert.equal(asked, 3);
  assert.match(container.textContent ?? "", /Nothing logged yet/);
});
