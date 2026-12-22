/**
 * Tier list screens: the index's New list landing (H5-126).
 */
import { spyOn } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof window === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/tier-lists?new=1" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { onOverlayEntry, resetLayers, useOverlayLayer } =
  await import("@/components/app/overlays/layers");
const { landOnCreatedList } = await import("./lists/land-on-list");
const { useNewListOpen } = await import("./TierListsPage");

describe("H5-126: Create from /tier-lists?new=1 lands on the new list", () => {
  test("closing drops ?new=1 in place and the only navigation is the push", async () => {
    resetLayers();
    window.history.replaceState(null, "", "/tier-lists?new=1");
    const pushes: string[] = [];
    const replaces: string[] = [];
    const replaceState = window.history.replaceState.bind(window.history);
    let setOpen: (open: boolean) => void = () => {};
    function Index() {
      const [open, onOpenChange] = useNewListOpen(true);
      setOpen = onOpenChange;
      useOverlayLayer(open, () => onOpenChange(false));
      return null;
    }
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<Index />));
    assert.equal(onOverlayEntry(), true, "the open sheet pushed its entry");
    window.history.replaceState = (data, unused, url) => {
      replaces.push(String(url));
      replaceState(data, unused, url);
    };
    try {
      await act(async () => {
        landOnCreatedList(
          "list-1",
          () => setOpen(false),
          (href) => pushes.push(href),
        );
      });
      await new Promise((resolve) => setTimeout(resolve, 500));
    } finally {
      window.history.replaceState = replaceState;
    }
    // No router replace could be queued against the push: the address was
    // rewritten in place, before the push.
    assert.deepEqual(pushes, ["/tier-lists/list-1"]);
    assert.deepEqual(replaces, ["/tier-lists"]);
    assert.equal(window.location.pathname, "/tier-lists");
    assert.equal(window.location.search, "");
    await act(async () => root.unmount());
    container.remove();
    resetLayers();
  });

  test("a dismissed sheet drops ?new=1 too", async () => {
    resetLayers();
    window.history.replaceState(null, "", "/tier-lists?new=1");
    let setOpen: (open: boolean) => void = () => {};
    function Index() {
      const [open, onOpenChange] = useNewListOpen(true);
      setOpen = onOpenChange;
      useOverlayLayer(open, () => onOpenChange(false));
      return null;
    }
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<Index />));
    await act(async () => setOpen(false));
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(window.location.search, "");
    await act(async () => root.unmount());
    container.remove();
    resetLayers();
  });
});

describe("R-14: the quick look's heart refreshes the pages", () => {
  for (const lands of [true, false]) {
    test(
      lands ? "once the write lands" : "not when it is refused",
      async () => {
        const refreshModule = await import("@/hooks/useBackgroundRefresh");
        const { Client, Provider, fetchExchange } = await import("urql");
        const { useEntryFavorite } = await import("./TierListView");
        let refreshes = 0;
        const spy = spyOn(refreshModule, "refreshPages").mockImplementation(
          () => {
            refreshes += 1;
          },
        );
        const answers: typeof fetch = async (_url, init) => {
          const { query } = JSON.parse(String(init?.body)) as { query: string };
          const data = query.includes("mutation")
            ? {
                setFavorite: lands
                  ? {
                      __typename: "SetFavoritePayload",
                      itemId: "w1",
                      favorited: false,
                      favoriteCount: 0,
                    }
                  : {
                      __typename: "NotFoundError",
                      code: "NOT_FOUND",
                      message: "gone",
                    },
              }
            : {
                item: {
                  __typename: "QueryItemSuccess",
                  data: { __typename: "Wine", id: "w1", isFavorite: true },
                },
              };
          return new Response(JSON.stringify({ data }), {
            headers: { "content-type": "application/json" },
          });
        };
        const client = new Client({
          url: "http://test.invalid/graphql",
          exchanges: [fetchExchange],
          fetch: answers,
          preferGetMethod: false,
        });
        const entry = { kind: "item", id: "w1", type: "WINE" } as const;
        function Probe() {
          const favorite = useEntryFavorite(entry);
          return (
            <button
              type="button"
              aria-pressed={favorite.on}
              onClick={() => void favorite.toggle(!favorite.on)}
            />
          );
        }
        const host = document.createElement("div");
        document.body.append(host);
        const root = createRoot(host);
        const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
        const pressed = () =>
          host.querySelector("button")?.getAttribute("aria-pressed");
        try {
          await act(async () => {
            root.render(
              <Provider value={client}>
                <Probe />
              </Provider>,
            );
            await settle();
          });
          assert.equal(pressed(), "true");
          await act(async () => {
            host.querySelector("button")?.click();
            await settle();
          });
          assert.equal(pressed(), lands ? "false" : "true");
          assert.equal(refreshes, lands ? 1 : 0);
        } finally {
          await act(async () => root.unmount());
          host.remove();
          spy.mockRestore();
        }
      },
    );
  }
});
