/**
 * The Lists index rows of the 5B fix round: a mosaic photo that fails falls
 * back to the no-photo plate (F-82), the compact "Lists" bar once the title
 * has scrolled away, and Discover's names in Yours' large light style
 * (F-83 / FI3-25).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof window === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/tier-lists" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/tier-lists",
  useSearchParams: () => new URLSearchParams(),
}));

const React = await import("react");
const { act, useRef } = React;
const { createRoot } = await import("react-dom/client");
const { renderToStaticMarkup } = await import("react-dom/server");
const { ListCard } = await import("./ListCard");
const { CompactListsBar, useScrolledAway } = await import("./CompactListsBar");

const entry = (id: string, position: number) => ({
  id,
  band: 5,
  position,
  entryType: "BEER",
  item: {
    __typename: "Beer" as const,
    id: `item-${id}`,
    type: "BEER",
    name: id,
    images: {
      edges: [
        {
          node: {
            id: `img-${id}`,
            placeholder: null,
            file: { id: `f-${id}`, url: `https://files.example/${id}.jpg` },
          },
        },
      ],
    },
  },
  place: null,
});

const card = (overrides: Record<string, unknown> = {}) =>
  ({
    __typename: "TierList",
    id: "tl-1",
    name: "Beers, ranked",
    privacy: "FRIENDS",
    listType: "beer",
    itemCount: 4,
    contentUpdatedAt: "2026-09-13T10:00:00.000Z",
    createdById: "me",
    createdBy: { id: "me", displayName: "Test", avatarUrl: null },
    top: {
      edges: ["a", "b", "c", "d"].map((id, i) => ({ node: entry(id, i) })),
    },
    bandCounts: [0, 0, 0, 0, 0, 4],
    ...overrides,
  }) as never;

async function mount(node: React.ReactNode) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(node));
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe("F-82: a mosaic photo that fails shows the no-photo plate", () => {
  test("the failed tile drops its image for the kind glyph; the rest keep theirs", async () => {
    const view = await mount(<ListCard list={card()} mine />);
    const images = () => [...view.container.querySelectorAll("img")];
    assert.equal(images().length, 4);
    const first = images()[0];
    assert.ok(first);
    await act(async () => {
      first.dispatchEvent(new Event("error"));
    });
    assert.equal(images().length, 3, "the broken image is gone");
    const cells = view.container.querySelectorAll(
      "[data-slot=rank-chip]",
    ).length;
    assert.equal(cells, 4, "every cell keeps its rank chip");
    assert.ok(
      view.container.querySelector("svg"),
      "the plate draws the kind's glyph",
    );
    await view.unmount();
  });
});

describe("F-83 / FI3-25: Lists index", () => {
  test("someone else's card names in the large light style, as Yours", () => {
    const html = renderToStaticMarkup(
      <ListCard
        list={card({
          id: "tl-2",
          createdById: "u2",
          createdBy: { id: "u2", displayName: "Test Two", avatarUrl: null },
        })}
        mine={false}
      />,
    );
    assert.match(html, /<h3 class="[^"]*\bt-title font-light\b/);
    assert.doesNotMatch(html, /<h3 class="[^"]*\bt-head\b/);
  });

  test("the compact bar is hidden and inert until the title scrolls away", async () => {
    const observers: ((entries: { isIntersecting: boolean }[]) => void)[] = [];
    const real = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        observers.push(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as never;
    function Page() {
      const ref = useRef<HTMLElement | null>(null);
      const away = useScrolledAway(ref);
      return (
        <div>
          <CompactListsBar show={away} />
          <header ref={ref}>
            <h1>Lists</h1>
          </header>
        </div>
      );
    }
    const view = await mount(<Page />);
    const bar = () =>
      view.container.querySelector<HTMLElement>("[data-slot=lists-compact]");
    assert.equal(bar()?.hasAttribute("data-show"), false);
    assert.equal(bar()?.hasAttribute("inert"), true);
    assert.equal(
      bar()?.querySelector("[aria-hidden]")?.textContent,
      "Lists",
      "the bar's title is hidden from screen readers (the h1 names the page)",
    );
    await act(async () => {
      for (const notify of observers) notify([{ isIntersecting: false }]);
    });
    assert.equal(bar()?.hasAttribute("data-show"), true);
    assert.equal(bar()?.hasAttribute("inert"), false);
    assert.ok(bar()?.querySelector("[data-slot=me-avatar]"), "Me at the right");
    await act(async () => {
      for (const notify of observers) notify([{ isIntersecting: true }]);
    });
    assert.equal(bar()?.hasAttribute("data-show"), false);
    await view.unmount();
    globalThis.IntersectionObserver = real;
  });
});
