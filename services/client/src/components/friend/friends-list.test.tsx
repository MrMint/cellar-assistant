/**
 * `/friends` (Social-Friends 01, 16, 19, empty): Requests, Friends and Sent,
 * each write on its own row's request or person and no other's — Accept and
 * Decline the request on that row, Cancel the request you sent on that row
 * (L2: `rejectFriendRequest`), Add the person on that search row. Remove is
 * not here any more: it lives on the profile. urql, the list walker, the
 * router and the search field are stood in for.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { useEffect } from "react";

GlobalRegistrator.register({ url: "http://localhost/friends" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
/** The width the page sees: false is a phone, true is `md` and up. */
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
let searchTerm = "";
let searchAnswer: "people" | "none" | "failed" = "people";
let refreshes = 0;
const policies: unknown[] = [];
let viewerName: string | null = null;
const calls: { name: string; variables: unknown }[] = [];
const toasts: string[] = [];
type ToastOptions = {
  undo?: () => void;
  onAutoClose?: () => void;
  onClose?: () => void;
};
/** Each toast's options, by message: its Undo and its close callbacks. */
const raised = new Map<string, ToastOptions>();

const ok: Record<string, unknown> = {
  SendFriendRequest: {
    sendFriendRequest: { __typename: "FriendRequest", id: "r-new" },
  },
  AcceptFriendRequestAction: {
    acceptFriendRequest: { __typename: "AcceptFriendRequestPayload" },
  },
  RejectFriendRequestAction: {
    rejectFriendRequest: { __typename: "RejectFriendRequestPayload" },
  },
};

mock.module("urql", () => ({
  createRequest: () => ({}),
  useClient: () => ({
    createRequestOperation: () => ({ key: 0 }),
    operations$: () => {},
    reexecuteOperation: () => {},
    query: () => ({ toPromise: async () => ({}) }),
  }),
  useQuery: (args: { pause?: boolean }) => [
    {
      fetching: false,
      error:
        !args.pause && searchAnswer === "failed"
          ? new Error("[Network] Failed to fetch")
          : undefined,
      data:
        args.pause || searchAnswer === "failed"
          ? undefined
          : {
              userSearch: {
                __typename: "UserSearchConnection",
                edges:
                  searchAnswer === "none"
                    ? []
                    : [
                        {
                          node: {
                            userId: "u-5",
                            displayName: "Demo Five",
                            avatarUrl: null,
                          },
                        },
                        {
                          node: {
                            userId: "u-6",
                            displayName: "Demo Six",
                            avatarUrl: null,
                          },
                        },
                      ],
              },
            },
    },
    () => {},
  ],
  useMutation: (document: {
    definitions?: { kind?: string; name?: { value?: string } }[];
  }) => {
    const name =
      document.definitions?.find(
        (definition) => definition.kind === "OperationDefinition",
      )?.name?.value ?? "";
    return [
      { fetching: false },
      async (variables: unknown) => {
        calls.push({ name, variables });
        return { data: ok[name] };
      },
    ];
  },
}));
mock.module("@/lib/paging/use-whole-connection", () => ({
  useWholeConnection: (options: {
    variables: (after: null) => object;
    requestPolicy?: string;
  }) => {
    policies.push(options.requestPolicy);
    const { direction } = options.variables(null) as {
      direction?: "INCOMING" | "OUTGOING";
    };
    return {
      rows: direction === undefined ? lists.friends : lists[direction],
      loading: false,
      failure: null,
      refresh: () => {
        refreshes += 1;
      },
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
mock.module("@/components/app/notify", () => ({
  notify: (message: string, options: ToastOptions = {}) => {
    toasts.push(message);
    raised.set(message, options);
    return message;
  },
  dismissNotification: () => {},
  pauseToasts: () => () => {},
  UNDO_TOAST_MS: 5000,
}));
mock.module("@/components/shell/SearchField", () => ({
  SearchField: ({ onDebounced }: { onDebounced: (v: string) => void }) => {
    useEffect(() => {
      if (searchTerm !== "") onDebounced(searchTerm);
    }, [onDebounced]);
    return null;
  },
}));
mock.module("@/components/share/InviteFriendsCard", () => ({
  InviteSheet: () => null,
}));
mock.module("@/components/app/overlays/ShellViewer", () => ({
  useShellViewer: () => ({ displayName: viewerName }),
}));
mock.module("./FriendPane", () => ({ FriendPane: () => null }));

const { act, Activity } = await import("react");
const { createRoot } = await import("react-dom/client");
const { FriendsClient } = await import("./FriendsClient");
const { handleAppKey } = await import("@/components/app/overlays/app-keys");

const shell = {
  navigate: () => {},
  openKeys: () => {},
  focusSearch: () => false,
};
/** A key through the app element's dispatcher: whether the shell took it
 * (and so prevented the browser's default). */
const press = (key: string, target: EventTarget = document.body) =>
  handleAppKey(
    {
      key,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      target,
      preventDefault: () => {},
    },
    shell,
    { armed: false },
  );

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  wide = false;
  lists.friends = [];
  lists.INCOMING = [];
  lists.OUTGOING = [];
  searchTerm = "";
  searchAnswer = "people";
  refreshes = 0;
  policies.length = 0;
  viewerName = null;
  calls.length = 0;
  toasts.length = 0;
  raised.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const byLabel = (label: string) => {
  const found = container.querySelector(`button[aria-label="${label}"]`);
  if (!(found instanceof HTMLElement)) throw new Error(`no "${label}"`);
  return found;
};

const click = async (el: HTMLElement) => {
  await act(async () => {
    el.click();
    await new Promise((r) => setTimeout(r, 20));
  });
};

/** Runs a toast's callback (its Undo, or its time running out). */
const onToast = async (message: string, which: keyof ToastOptions) => {
  const options = raised.get(message);
  if (options === undefined) throw new Error(`no toast "${message}"`);
  await act(async () => {
    options[which]?.();
    await new Promise((r) => setTimeout(r, 20));
  });
};

const render = async () => {
  await act(async () => root.render(<FriendsClient />));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 10));
  });
};

describe("/friends", () => {
  test("nobody yet: one solid Invite", async () => {
    await render();
    assert.match(container.textContent ?? "", /No friends yet/);
    assert.equal(
      [...container.querySelectorAll("button")].filter(
        (b) => b.textContent?.trim() === "Invite",
      ).length,
      1,
    );
    assert.match(container.textContent ?? "", /see each other's lists/);
  });

  test("a name in search opens that person (PEOPLE-26)", async () => {
    searchTerm = "Demo";
    await render();
    assert.equal(
      container.querySelector('a[href="/users/u-5"]')?.textContent,
      "Demo Five",
    );
  });

  test("no match says how to find them, with one Invite (PEOPLE-27)", async () => {
    searchTerm = "Zed";
    searchAnswer = "none";
    await render();
    assert.match(container.textContent ?? "", /No one matches “Zed”/);
    assert.match(container.textContent ?? "", /Send them an invite/);
    assert.equal(
      [...container.querySelectorAll("button")].filter(
        (b) => b.textContent?.trim() === "Invite",
      ).length,
      1,
    );
  });

  test('a search that failed is not "no one matches" (PEOPLE-13)', async () => {
    searchTerm = "Demo";
    searchAnswer = "failed";
    await render();
    const text = container.textContent ?? "";
    assert.match(text, /Couldn't search/);
    assert.match(text, /Try again/);
    assert.doesNotMatch(text, /No one matches|People\s*0/);
  });

  test("the lists are read again when the page opens and when it is shown again (PEOPLE-2)", async () => {
    const draw = (mode: "visible" | "hidden") =>
      act(async () =>
        root.render(
          <Activity mode={mode}>
            <FriendsClient />
          </Activity>,
        ),
      );
    await draw("visible");
    assert.ok(policies.length > 0);
    assert.ok(policies.every((policy) => policy === "cache-and-network"));
    assert.equal(refreshes, 0);
    await draw("hidden");
    await draw("visible");
    assert.equal(refreshes, 3, "friends, incoming, outgoing");
  });

  test("someone with a code for a name is asked for one (START-9)", async () => {
    viewerName = "member-c38853";
    await render();
    assert.match(
      container.textContent ?? "",
      /Friends see you as member-c38853/,
    );
    assert.ok(container.querySelector('a[href="/users/edit"]'));
    await act(async () => root.unmount());
    root = createRoot(container);
    viewerName = "Jo";
    await render();
    assert.equal(container.querySelector('a[href="/users/edit"]'), null);
  });

  test("sections with counts; friends link to their profiles; no Remove on the list", async () => {
    lists.friends = [
      { since: "2026-10-01T00:00:00Z", user: person("u-2", "Test Two") },
    ];
    lists.INCOMING = [
      { id: "r-in", status: "PENDING", user: person("u-3", "Demo Three") },
    ];
    lists.OUTGOING = [
      { id: "r-out", status: "PENDING", user: person("u-4", "Demo Four") },
    ];
    await render();
    const headings = [...container.querySelectorAll("h2")].map(
      (h) => h.textContent,
    );
    assert.deepEqual(headings, ["Requests", "Friends", "Sent"]);
    assert.ok(container.querySelector('a[href="/users/u-2"]'));
    assert.doesNotMatch(container.textContent ?? "", /Remove/);
  });

  test("Accept and Decline act on their own row's request", async () => {
    lists.INCOMING = [
      { id: "r-a", status: "PENDING", user: person("u-3", "Demo Three") },
      { id: "r-b", status: "PENDING", user: person("u-4", "Demo Four") },
    ];
    await render();
    await click(byLabel("Accept Demo Four"));
    await click(byLabel("Decline Demo Three"));
    await onToast("Declined Demo Three’s request", "onAutoClose");
    assert.deepEqual(calls, [
      { name: "AcceptFriendRequestAction", variables: { requestId: "r-b" } },
      { name: "RejectFriendRequestAction", variables: { requestId: "r-a" } },
    ]);
    assert.deepEqual(toasts, [
      "Demo Four is your friend",
      "Declined Demo Three’s request",
    ]);
  });

  test("Cancel on a sent request cancels that one only", async () => {
    lists.OUTGOING = [
      { id: "r-1", status: "PENDING", user: person("u-7", "Demo Seven") },
      { id: "r-2", status: "PENDING", user: person("u-8", "Demo Eight") },
    ];
    await render();
    await click(byLabel("Cancel request to Demo Eight"));
    await onToast("Request to Demo Eight canceled", "onClose");
    assert.deepEqual(calls, [
      { name: "RejectFriendRequestAction", variables: { requestId: "r-2" } },
    ]);
  });

  test("Add on a search row asks for that person", async () => {
    searchTerm = "Demo";
    await render();
    await click(byLabel("Add Demo Six"));
    assert.deepEqual(calls, [
      { name: "SendFriendRequest", variables: { userId: "u-6" } },
    ]);
    assert.deepEqual(toasts, ["Request sent to Demo Six"]);
  });

  // F-90 (CD-3): the list's keys are desktop keys. On a phone they are the
  // browser's (arrows scroll), and Enter on a focused button presses it.
  test("on a phone the arrows and Enter stay the browser's", async () => {
    lists.friends = [
      { since: "2026-10-01T00:00:00Z", user: person("u-2", "Test Two") },
    ];
    await render();
    assert.equal(press("ArrowDown"), false);
    assert.equal(press("ArrowUp"), false);
    assert.equal(press("Enter"), false);
  });

  test("Enter on a focused button presses it, at every width", async () => {
    wide = true;
    lists.friends = [
      { since: "2026-10-01T00:00:00Z", user: person("u-2", "Test Two") },
    ];
    lists.INCOMING = [
      { id: "r-in", status: "PENDING", user: person("u-3", "Demo Three") },
    ];
    await render();
    assert.equal(press("Enter", byLabel("Accept Demo Three")), false);
    assert.equal(press("ArrowDown"), true, "the desktop list keeps J/K");
  });

  // F-91 (CD-4): Decline and Cancel each end in a toast with Undo, and the
  // write waits for it (only the other person could undo a decline).
  test("Decline hides the request, and Undo brings it back unsent", async () => {
    lists.INCOMING = [
      { id: "r-a", status: "PENDING", user: person("u-3", "Demo Three") },
    ];
    await render();
    await click(byLabel("Decline Demo Three"));
    assert.deepEqual(toasts, ["Declined Demo Three’s request"]);
    assert.deepEqual(calls, [], "nothing is sent while Undo is offered");
    assert.equal(
      container.querySelector('button[aria-label="Decline Demo Three"]'),
      null,
    );
    await onToast("Declined Demo Three’s request", "undo");
    await onToast("Declined Demo Three’s request", "onClose");
    assert.deepEqual(calls, []);
    byLabel("Decline Demo Three");
  });

  test("Cancel request hides it with Undo; leaving the page sends it", async () => {
    lists.OUTGOING = [
      { id: "r-2", status: "PENDING", user: person("u-8", "Demo Eight") },
    ];
    await render();
    await click(byLabel("Cancel request to Demo Eight"));
    assert.deepEqual(toasts, ["Request to Demo Eight canceled"]);
    assert.deepEqual(calls, []);
    assert.equal(
      container.querySelector(
        'button[aria-label="Cancel request to Demo Eight"]',
      ),
      null,
    );
    await act(async () => root.unmount());
    root = createRoot(container);
    assert.deepEqual(calls, [
      { name: "RejectFriendRequestAction", variables: { requestId: "r-2" } },
    ]);
  });
});
