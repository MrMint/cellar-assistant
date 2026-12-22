/**
 * F-14 (WALK-B-5): after Add on a /friends search row, the row says
 * Requested, not Add, and a person already asked or already a friend is
 * never offered Add. Doubles as in `FriendsClient.test.tsx`.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/friends" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
let wide = false;
window.matchMedia = ((query: string) => ({
  matches: wide,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

type Person = { id: string; displayName: string; avatarUrl: null };
const person = (id: string, displayName: string): Person => ({
  id,
  displayName,
  avatarUrl: null,
});
const lists = {
  friends: [] as { since: string; user: Person }[],
  INCOMING: [] as { id: string; status: string; user: Person }[],
  OUTGOING: [] as { id: string; status: string; user: Person }[],
};

const omar = { userId: "u-omar", displayName: "Omar Haddad", avatarUrl: null };
const sent: string[] = [];
mock.module("urql", () => ({
  createRequest: () => ({}),
  useClient: () => ({
    createRequestOperation: () => ({ key: 0 }),
    operations$: () => {},
    reexecuteOperation: () => {},
    query: () => ({ toPromise: async () => ({}) }),
  }),
  useQuery: ({ pause }: { pause?: boolean }) => [
    {
      fetching: false,
      data: pause
        ? undefined
        : {
            userSearch: {
              __typename: "UserSearchConnection",
              edges: [{ node: omar }],
            },
          },
    },
    () => {},
  ],
  useMutation: () => [
    { fetching: false },
    async ({ userId }: { userId?: string }) => {
      if (userId !== undefined) sent.push(userId);
      return {
        data: {
          sendFriendRequest: { __typename: "FriendRequest", id: "r-new" },
        },
      };
    },
  ],
}));
mock.module("@/lib/paging/use-whole-connection", () => ({
  useWholeConnection: (options: { variables: (after: null) => object }) => {
    const { direction } = options.variables(null) as {
      direction?: "INCOMING" | "OUTGOING";
    };
    return {
      rows: direction === undefined ? lists.friends : lists[direction],
      loading: false,
      failure: null,
      refresh: () => {},
      retry: () => {},
    };
  },
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    refresh: () => {},
    back: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/friends",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/components/shell/SearchField", () => ({
  SearchField: ({ onDebounced }: { onDebounced: (term: string) => void }) => {
    const { useEffect } = require("react") as typeof import("react");
    useEffect(() => onDebounced("Omar"), [onDebounced]);
    return null;
  },
}));
mock.module("@/components/share/InviteFriendsCard", () => ({
  InviteSheet: () => null,
}));
mock.module("./FriendPane", () => ({ FriendPane: () => null }));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { FriendsClient, searchRelation } = await import("./FriendsClient");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  wide = false;
  sent.length = 0;
  lists.friends = [];
  lists.INCOMING = [];
  lists.OUTGOING = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 10));
  });

const render = async () => {
  await act(async () => root.render(<FriendsClient />));
  await settle();
};

const addButton = () =>
  container.querySelector('button[aria-label="Add Omar Haddad"]');

describe("/friends search after Add (F-14)", () => {
  test("Add sends one request, then the row says Requested", async () => {
    await render();
    const add = addButton();
    assert.ok(add, "a stranger's row offers Add");
    await act(async () => (add as HTMLButtonElement).click());
    await settle();
    assert.deepEqual(sent, ["u-omar"]);
    assert.equal(addButton(), null, "Add is gone after the request");
    assert.match(container.textContent ?? "", /Requested/);
  });

  test("someone you already asked is never offered Add", async () => {
    lists.OUTGOING = [
      { id: "r-1", status: "PENDING", user: person("u-omar", "Omar Haddad") },
    ];
    await render();
    assert.equal(addButton(), null);
  });

  test("a friend is never offered Add", async () => {
    lists.friends = [
      { since: "2026-01-01", user: person("u-omar", "Omar Haddad") },
    ];
    await render();
    assert.equal(addButton(), null);
  });

  test("searchRelation: friend, requested, none", () => {
    const of = searchRelation({
      friends: ["a"],
      outgoing: ["b"],
      sentTo: new Set(["c"]),
    });
    assert.equal(of("a"), "friend");
    assert.equal(of("b"), "requested");
    assert.equal(of("c"), "requested");
    assert.equal(of("d"), "none");
  });
});
