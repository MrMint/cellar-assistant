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
mock.module("urql", () => ({
  ...realUrql,
  useQuery: ({ pause }: { pause?: boolean }) => [
    {
      data:
        pause === true
          ? undefined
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
  ],
  useMutation: () => [{ fetching: false }, async () => ({})],
  useClient: () => ({}),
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
