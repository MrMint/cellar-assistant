/**
 * Tier list screens: the index's New list landing (H5-126).
 */
import { spyOn } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { TierListItemDisplay } from "./types";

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

describe("a picture that doesn't load", () => {
  const show = async () => {
    resetLayers();
    window.history.replaceState(null, "", "/tier-lists/list-1");
    const { Client, Provider } = await import("urql");
    const { TierListView } = await import("./TierListView");
    const { AppRouterContext } =
      await import("next/dist/shared/lib/app-router-context.shared-runtime");
    const router = {
      push: () => {},
      replace: () => {},
      refresh: () => {},
      back: () => {},
      forward: () => {},
      prefetch: () => {},
    };
    const entry = (n: number) =>
      ({
        id: `row-${n}`,
        name: `Rioja ${n}`,
        subtitle: "",
        href: `/wines/w-${n}`,
        type: "wine",
        band: 5,
        position: n,
        photoUrl: `https://files.test/w-${n}.jpg`,
      }) as unknown as TierListItemDisplay;
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const client = new Client({ url: "http://test.invalid", exchanges: [] });
    await act(async () =>
      root.render(
        <AppRouterContext.Provider value={router as never}>
          <Provider value={client}>
            <TierListView
              tierListId="list-1"
              items={[entry(1), entry(2)]}
              isOwner={false}
              listType="wine"
            />
          </Provider>
        </AppRouterContext.Provider>,
      ),
    );
    const close = async () => {
      await act(async () => root.unmount());
      host.remove();
      resetLayers();
    };
    return { host, close };
  };

  test("R-135: a row's is the kind's glyph, for that row only", async () => {
    const { host, close } = await show();
    const tiles = () => [
      ...host.querySelectorAll<HTMLElement>('[data-slot="row-photo"]'),
    ];
    assert.equal(tiles().length, 2);
    const image = tiles()[0]?.querySelector("img");
    assert.ok(image, "no picture in the row");
    await act(async () => {
      image.dispatchEvent(new Event("error"));
    });
    assert.equal(tiles()[0]?.querySelector("img"), null);
    assert.ok(tiles()[0]?.querySelector('[data-slot="row-glyph"]'));
    assert.ok(tiles()[1]?.querySelector("img"), "the next row's is gone");
    await close();
  });

  test("R-93: the quick look's is the glyph and Add a photo, for that entry only", async () => {
    const { close } = await show();
    const plate = () =>
      document.querySelector<HTMLElement>('[data-slot="quick-look-photo"]');
    await act(async () => {
      [...document.querySelectorAll("a")]
        .find((a) => a.getAttribute("aria-label")?.startsWith("Rioja 1, #"))
        ?.dispatchEvent(
          new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
        );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const image = plate()?.querySelector("img");
    assert.ok(image, "no picture in the quick look");
    await act(async () => {
      image.dispatchEvent(new Event("error"));
    });
    assert.equal(plate()?.querySelector("img"), null);
    assert.equal(
      plate()?.querySelector("a")?.getAttribute("href"),
      "/wines/w-1?photo=1",
    );
    await act(async () =>
      document
        .querySelector<HTMLElement>('button[aria-label="Next wine"]')
        ?.click(),
    );
    assert.ok(plate()?.querySelector("img"), "the next one's picture is gone");
    await close();
  });
});
