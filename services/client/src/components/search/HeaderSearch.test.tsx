/**
 * MC-header (L4): a screen sets the header search's scope and placeholder
 * through `DesktopHeaderContent`, and leaving puts back the default. The
 * field itself moved here from the header unchanged.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/tier-lists" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const pushes: string[] = [];
const router = {
  push: (href: string) => {
    pushes.push(href);
  },
  replace: () => {},
  back: () => {},
  forward: () => {},
  refresh: () => {},
  prefetch: () => {},
};
mock.module("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/tier-lists",
  useSearchParams: () => new URLSearchParams(),
}));

// Recent is per account (search-recents.ts): the popover reads the viewer's.
const auth = await import("@/lib/api/auth-client");
mock.module("@/lib/api/auth-client", () => ({
  ...auth,
  useSession: () => ({
    session: { user: { id: "viewer-1" } },
    status: "ready",
    refresh: async () => {},
    signOut: async () => {},
  }),
}));

const OPENED = [
  {
    key: "places:p1",
    section: "places",
    title: "Copper Still Cocktail Room",
    line: "Place · Cocktail bar",
    href: "/places/p1",
    thumb: { kind: "icon", icon: "place" },
  },
  {
    key: "lists:l1",
    section: "lists",
    title: "Every place, ranked",
    line: "List · 113 places",
    href: "/tier-lists/l1",
    thumb: { kind: "icon", icon: "list" },
  },
];

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { DesktopHeader, DesktopHeaderContent, DesktopHeaderProvider } =
  await import("@/components/shell/DesktopHeader");
const { HEADER_SEARCH_LABEL, HEADER_SEARCH_SCOPES } = await import(
  "./HeaderSearch"
);

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  pushes.length = 0;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

function Shell({ lists }: { lists: boolean }) {
  return (
    <DesktopHeaderProvider>
      <DesktopHeader scrollerRef={{ current: null }} />
      {lists && (
        <DesktopHeaderContent
          title="Lists"
          search={{ scope: "lists", placeholder: "Search lists" }}
        />
      )}
    </DesktopHeaderProvider>
  );
}

const field = () =>
  host.querySelector<HTMLInputElement>('[data-slot="header-search"] input');

/** Types `text` into the header field as React sees a keystroke. */
const typeInto = (text: string) =>
  act(async () => {
    const input = field();
    assert.ok(input);
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("the header search", () => {
  test("A96's order puts Lists between Places and Recipes (L4)", () => {
    assert.deepEqual(
      HEADER_SEARCH_SCOPES.map((s) => s.label),
      ["All", "Items", "Places", "Lists", "Recipes", "Makers", "Cellars"],
    );
  });

  test("a screen's scope and placeholder hold while it is mounted", async () => {
    await act(async () => root.render(<Shell lists />));
    assert.equal(field()?.placeholder, "Search lists");
    assert.equal(field()?.getAttribute("aria-label"), "Search lists");
    await act(async () => field()?.focus());
    await typeInto("rye");
    const lit = host.querySelector(
      '[data-slot="header-search-popover"] fieldset [aria-pressed="true"]',
    );
    assert.equal(lit?.textContent, "Lists");
    const input = field();
    assert.ok(input);
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    assert.deepEqual(pushes, ["/search?q=rye&in=lists"]);
  });

  test("search-pop: no kind chips before a query; Recent is what you opened", async () => {
    window.localStorage.setItem(
      "ca.search.recents:viewer-1",
      JSON.stringify(OPENED),
    );
    await act(async () => root.render(<Shell lists={false} />));
    await act(async () => field()?.focus());
    const pop = host.querySelector('[data-slot="header-search-popover"]');
    assert.ok(pop);
    assert.equal(pop.querySelector("fieldset"), null, "no chips yet");
    const rows = [...pop.querySelectorAll('section[aria-label="Recent"] li')];
    assert.deepEqual(
      rows.map((li) => li.textContent),
      [
        "Copper Still Cocktail RoomPlace · Cocktail bar",
        "Every place, rankedList · 113 places",
      ],
    );
    assert.equal(
      rows[0]?.querySelector("a")?.getAttribute("href"),
      "/places/p1",
    );
    window.localStorage.clear();
  });

  test("search-pop: ↓ then Return opens the second recent", async () => {
    window.localStorage.setItem(
      "ca.search.recents:viewer-1",
      JSON.stringify(OPENED),
    );
    await act(async () => root.render(<Shell lists={false} />));
    await act(async () => field()?.focus());
    const input = field();
    assert.ok(input);
    const key = (k: string) =>
      act(async () => {
        input.dispatchEvent(
          new KeyboardEvent("keydown", { key: k, bubbles: true }),
        );
      });
    await key("ArrowDown");
    await key("ArrowDown");
    const active = input.getAttribute("aria-activedescendant");
    assert.ok(active);
    assert.match(
      host.querySelector(`#${CSS.escape(active)}`)?.textContent ?? "",
      /Every place, ranked/,
    );
    await key("Enter");
    assert.deepEqual(pushes, ["/tier-lists/l1"]);
    // The write: the opened one goes first, under this account's key only.
    const kept = JSON.parse(
      window.localStorage.getItem("ca.search.recents:viewer-1") ?? "[]",
    ) as { key: string }[];
    assert.deepEqual(
      kept.map((entry) => entry.key),
      ["lists:l1", "places:p1"],
    );
    assert.deepEqual(Object.keys(window.localStorage), [
      "ca.search.recents:viewer-1",
    ]);
    window.localStorage.clear();
  });

  test("running a search writes no recent: Recent is what you open", async () => {
    await act(async () => root.render(<Shell lists={false} />));
    await act(async () => field()?.focus());
    await typeInto("rye");
    const input = field();
    assert.ok(input);
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    assert.deepEqual(pushes, ["/search?q=rye"]);
    assert.equal(window.localStorage.length, 0);
  });

  test("typing brings the kind chips; Cellars searches cellars, × clears", async () => {
    await act(async () => root.render(<Shell lists={false} />));
    await act(async () => field()?.focus());
    const input = field();
    assert.ok(input);
    await typeInto("rye");
    const pop = host.querySelector('[data-slot="header-search-popover"]');
    const chips = [...(pop?.querySelectorAll("fieldset button") ?? [])];
    assert.deepEqual(
      chips.map((b) => b.textContent),
      ["All", "Items", "Places", "Lists", "Recipes", "Makers", "Cellars"],
    );
    await act(async () => {
      (chips.at(-1) as HTMLButtonElement).click();
    });
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    assert.deepEqual(pushes, ["/search?q=rye&in=cellars"]);
    const clear = host.querySelector<HTMLButtonElement>(
      '[data-slot="header-search"] button[aria-label="Clear search"]',
    );
    assert.ok(clear, "× while the field holds words");
    await act(async () => clear.click());
    assert.equal(field()?.value, "");
  });

  test("leaving the screen puts back All and the default words", async () => {
    await act(async () => root.render(<Shell lists />));
    await act(async () => root.render(<Shell lists={false} />));
    assert.equal(field()?.placeholder, HEADER_SEARCH_LABEL);
    await act(async () => field()?.focus());
    await typeInto("rye");
    const lit = host.querySelector(
      '[data-slot="header-search-popover"] fieldset [aria-pressed="true"]',
    );
    assert.equal(lit?.textContent, "All");
  });
});
