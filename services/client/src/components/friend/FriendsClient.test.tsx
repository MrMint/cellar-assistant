/**
 * F-225 (V2-b-10): on /friends a request waiting on you names a person, and
 * their name opens their profile, as the friends' rows do; its Accept and
 * Decline stay buttons above that link. urql, the list walker and the router
 * are stood in for (the same doubles as `friends-list.test.tsx`).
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

mock.module("urql", () => ({
  useClient: () => ({ query: () => ({ toPromise: async () => ({}) }) }),
  useQuery: () => [{ fetching: false, data: undefined }, () => {}],
  useMutation: () => [{ fetching: false }, async () => ({ data: undefined })],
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
  SearchField: () => null,
}));
mock.module("@/components/share/InviteFriendsCard", () => ({
  InviteSheet: () => null,
}));
mock.module("./FriendPane", () => ({ FriendPane: () => null }));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { FriendsClient } = await import("./FriendsClient");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  wide = false;
  lists.friends = [];
  lists.INCOMING = [
    { id: "r-in", status: "PENDING", user: person("u-3", "Lena Okafor") },
  ];
  lists.OUTGOING = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const render = async () => {
  await act(async () => root.render(<FriendsClient />));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 10));
  });
};

describe("/friends requests (F-225)", () => {
  for (const desk of [false, true]) {
    test(`the request's name opens their profile (${desk ? "desktop" : "phone"})`, async () => {
      wide = desk;
      await render();
      const link = container.querySelector('a[href="/users/u-3"]');
      assert.ok(link, "the request's name is a link to /users/u-3");
      assert.equal(link.textContent, "Lena Okafor");
      assert.ok(
        container.querySelector('button[aria-label="Accept Lena Okafor"]'),
      );
      assert.ok(
        container.querySelector('button[aria-label="Decline Lena Okafor"]'),
      );
    });
  }
});
