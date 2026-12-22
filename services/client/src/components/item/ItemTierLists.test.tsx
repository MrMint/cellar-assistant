/**
 * F-124 (H5-47): a list's link opens the item page with `?list=<id>`, and
 * Your rank then leads with that list's rank when it is the viewer's —
 * not their biggest list's.
 *
 * urql is stood in for: `MyRankLists` answers the viewer and two own lists.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/beers/i-1?list=l-small" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const pushed: string[] = [];
const list = (id: string, itemCount: number) => ({
  node: { __typename: "TierList", id, createdById: "me", itemCount },
});
// The real module under the stand-ins, so any other import still resolves.
const realUrql = await import("urql");
/** ListRanks: the list's rows, each with the item it ranks. */
const ranks = (id: string) => ({
  tierList: {
    __typename: "TierList",
    id,
    itemCount: 1,
    items: {
      edges: [
        {
          node: {
            id: id === "l-big" ? "e-big" : "e-small",
            band: id === "l-big" ? 4 : 2,
            position: 0,
            item: { id: "i-1" },
            place: null,
          },
        },
      ],
    },
  },
});
/**
 * The removal's own result (H5-187, H5C-be-read-1): its `seq` is the edit
 * F-198's Undo names. Null: the removal failed with a NotFoundError.
 */
let removedSeq: number | null = 9;
/** F-81: the removal never reached the server. */
let removeTransportDown = false;
/** The list's top edit, which the page must no longer read (H5-187). */
let topEditReads = 0;
/** LISTS-1: a rank is never read from this page's cache alone. */
const policies: (string | undefined)[] = [];
mock.module("urql", () => ({
  ...realUrql,
  useQuery: ({
    pause,
    variables,
    requestPolicy,
  }: {
    requestPolicy?: string;
    pause?: boolean;
    variables?: { id?: string };
  }) => {
    policies.push(requestPolicy);
    return [
      {
        data:
          pause === true
            ? undefined
            : variables?.id !== undefined
              ? ranks(variables.id)
              : {
                  me: { __typename: "UserProfile", id: "me" },
                  myTierLists: {
                    __typename: "TierListConnection",
                    edges: [list("l-big", 113), list("l-small", 9)],
                  },
                },
        fetching: false,
      },
      () => {},
    ];
  },
  useMutation: () => [
    { fetching: false },
    async (variables: { tierListId: string; id: string }) => {
      // F-81 (C-core-5): the page removes through the shared action, so a
      // raw mutation from it is a duplicate write path.
      actions.push(`raw remove ${variables.id} ${variables.tierListId}`);
      return {
        data: {
          removeTierListItem:
            removedSeq === null
              ? {
                  __typename: "NotFoundError",
                  code: "NOT_FOUND",
                  message: "Not on this list",
                }
              : {
                  __typename: "RemovedTierListItem",
                  id: variables.id,
                  seq: removedSeq,
                },
        },
      };
    },
  ],
  useClient: () => ({
    createRequestOperation: () => ({ key: 0 }),
    operations$: () => {},
    reexecuteOperation: () => {},
    query: (document: unknown) => ({
      toPromise: async () => {
        // The ranks' own re-read after a write is not the top edit.
        if (document !== ListRanksQuery) topEditReads += 1;
        return { data: undefined };
      },
    }),
  }),
}));
const actions: string[] = [];
const { ListRanksQuery } = await import("@/components/tier-list/lists/queries");
mock.module("@/components/tier-list/actions", () => ({
  useTierListActions: () => ({
    reorderBandAction: async () => ({ success: true }),
    // As `useTierListActions` returns it: the removal's own edit seq, the
    // server's refusal as its message, a transport failure as its line.
    removeItemFromTierListAction: async (id: string, listId: string) => {
      actions.push(`remove ${id} ${listId}`);
      if (removeTransportDown) {
        return { success: false, error: "Couldn't reach Cellar. Try again." };
      }
      return removedSeq === null
        ? { success: false, error: "Not on this list" }
        : { success: true, editSeq: removedSeq };
    },
    undoAction: async (listId: string, seq: number) => {
      actions.push(`undo ${listId} #${seq}`);
      return { success: true, applied: {}, history: {} };
    },
  }),
}));
type Toast = {
  message: string;
  options?: { undo?: () => void; actionAriaLabel?: string };
};
const toasts: Toast[] = [];
const realNotify = await import("@/components/app/notify");
mock.module("@/components/app/notify", () => ({
  ...realNotify,
  notify: (message: string, options?: Toast["options"]) => {
    toasts.push({ message, options });
    return toasts.length;
  },
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({
    refresh: () => {},
    push: (href: string) => pushed.push(href),
    replace: () => {},
  }),
  usePathname: () => "/beers/i-1",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ItemTierLists, listFromSearch } = await import("./ItemTierLists");

const entries = [
  { id: "e-big", band: 4, tier_list: { id: "l-big", name: "Big shelf" } },
  { id: "e-small", band: 2, tier_list: { id: "l-small", name: "Small shelf" } },
];

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const rankRow = () =>
  document
    .querySelector('[data-slot="rank-row"]')
    ?.getAttribute("aria-label") ?? "";

describe("Your rank from a list's link (F-124)", () => {
  test("?list= names the list; blank or absent names none", () => {
    assert.equal(listFromSearch("?list=l-small"), "l-small");
    assert.equal(listFromSearch("?from=c1&list=%20"), null);
    assert.equal(listFromSearch(""), null);
  });

  test("each rank is read again, not only from this page's cache (LISTS-1)", async () => {
    policies.length = 0;
    await act(async () => {
      root.render(<ItemTierLists entries={entries} itemName="Stout" />);
    });
    assert.ok(policies.length > 0);
    assert.deepEqual([...new Set(policies)], ["cache-and-network"]);
  });

  test("the URL's list leads, not the biggest", async () => {
    await act(async () => {
      root.render(<ItemTierLists entries={entries} itemName="Stout" />);
    });
    assert.match(rankRow(), /Small shelf/);
    assert.doesNotMatch(rankRow(), /Big shelf/);
  });

  test("H5-144: the band sheet's Exact position… opens the list", async () => {
    await act(async () => {
      root.render(<ItemTierLists entries={entries} itemName="Stout" />);
    });
    const row = document.querySelector<HTMLElement>('[data-slot="rank-row"]');
    assert.ok(row, "no rank row");
    await act(async () => row.click());
    const exact = [...document.querySelectorAll("button")].find((b) =>
      /^Exact position/.test(b.textContent ?? ""),
    );
    assert.ok(exact, "no Exact position… in the band sheet");
    await act(async () => exact.click());
    assert.deepEqual(pushed, ["/tier-lists/l-small"]);
  });

  test("a list the page passed wins over the URL's", async () => {
    await act(async () => {
      root.render(
        <ItemTierLists entries={entries} itemName="Stout" fromListId={null} />,
      );
    });
    assert.match(rankRow(), /Big shelf/);
  });
});

describe("F-198: Remove from list's toast carries Undo (band-removed)", () => {
  const buttonNamed = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent?.trim() === name,
    );
  const removeFromList = async () => {
    await act(async () => {
      root.render(<ItemTierLists entries={entries} itemName="Stout" />);
    });
    const row = document.querySelector<HTMLElement>('[data-slot="rank-row"]');
    assert.ok(row, "no rank row");
    await act(async () => row.click());
    const remove = buttonNamed("Remove from list");
    assert.ok(remove, "no Remove from list in the band sheet");
    await act(async () => remove.click());
    // A phone confirms in a sheet; from `md` (happy-dom's 1024 wide window)
    // the band popover removes at once, with Undo (DSA-95).
    const confirm = buttonNamed("Remove");
    await act(async () => {
      confirm?.click();
      await new Promise((r) => setTimeout(r, 0));
    });
  };
  beforeEach(() => {
    actions.length = 0;
    toasts.length = 0;
  });

  test("the toast's Undo takes back this removal, by its seq", async () => {
    removedSeq = 9;
    topEditReads = 0;
    await removeFromList();
    assert.deepEqual(actions, ["remove e-small l-small"]);
    // The seq comes back with the removal: no second read of the history.
    assert.equal(topEditReads, 0);
    const toast = toasts.at(-1);
    assert.equal(toast?.message, "Removed from Small shelf");
    assert.ok(toast?.options?.undo, "no Undo on the removal's toast");
    assert.equal(
      toast?.options?.actionAriaLabel,
      "Undo removing Stout from Small shelf",
    );
    await act(async () => {
      toast?.options?.undo?.();
      await new Promise((r) => setTimeout(r, 0));
    });
    assert.deepEqual(actions.slice(1), ["undo l-small #9"]);
  });

  test("a removal the server refused says so, with no Undo", async () => {
    removedSeq = null;
    await removeFromList();
    assert.equal(toasts.at(-1)?.message, "Not on this list");
    assert.equal(toasts.at(-1)?.options?.undo, undefined);
    removedSeq = 9;
  });

  test("F-83 (W-b-14): the band popover opens on the checked band, not the first", async () => {
    await act(async () => {
      root.render(<ItemTierLists entries={entries} itemName="Stout" />);
    });
    const row = document.querySelector<HTMLElement>('[data-slot="rank-row"]');
    assert.ok(row, "no rank row");
    await act(async () => {
      row.click();
      await new Promise((r) => setTimeout(r, 20));
    });
    const focused = document.activeElement as HTMLElement | null;
    assert.equal(focused?.getAttribute("role"), "radio");
    assert.equal(focused?.getAttribute("aria-checked"), "true");
  });

  test("F-81: a removal that never reached the server says so in words, with no Undo", async () => {
    removeTransportDown = true;
    await removeFromList();
    removeTransportDown = false;
    assert.deepEqual(actions, ["remove e-small l-small"]);
    assert.equal(toasts.at(-1)?.message, "Couldn't reach Cellar. Try again.");
    assert.equal(toasts.at(-1)?.options?.undo, undefined);
  });
});
