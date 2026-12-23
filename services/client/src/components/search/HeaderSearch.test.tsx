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
  usePathname: () => pathname,
  useSearchParams: () => params,
}));
let pathname = "/tier-lists";
/** The URL's query string as the screen under the header last wrote it. */
let params = new URLSearchParams();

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

// F-275 (N07/D25): Photo is offered only where the deployment can search by
// image or read a label. Each test starts with both on; null is "not yet known".
type Capabilities = import("@/lib/ai/capabilities").AiCapabilities;
const ALL_ON = {
  imageSearch: true,
  labelRead: true,
} as Partial<Capabilities> as Capabilities;
let capabilities: Capabilities | null = ALL_ON;
const realCapabilities = await import("@/lib/ai/capabilities");
mock.module("@/lib/ai/capabilities", () => ({
  ...realCapabilities,
  useAiCapabilities: () => capabilities,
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
const { HeaderSearch, HEADER_SEARCH_LABEL, HEADER_SEARCH_SCOPES } =
  await import("./HeaderSearch");

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  pushes.length = 0;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  params = new URLSearchParams();
  pathname = "/tier-lists";
  capabilities = ALL_ON;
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
    // R-577: words that don't fit a narrow window end in an ellipsis.
    assert.ok(field()?.classList.contains("text-ellipsis"));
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

  test("HOME-19: picking a chip with Enter, then Enter, searches", async () => {
    await act(async () => root.render(<Shell lists={false} />));
    await act(async () => field()?.focus());
    await typeInto("rye");
    const key = (name: string) =>
      act(async () => {
        field()?.dispatchEvent(
          new KeyboardEvent("keydown", { key: name, bubbles: true }),
        );
      });
    const lit = () =>
      host.querySelector('fieldset [aria-pressed="true"]')?.textContent;
    await key("ArrowDown");
    await key("ArrowDown");
    await key("Enter");
    assert.equal(lit(), "Items");
    assert.deepEqual(pushes, []);
    await key("Enter");
    assert.deepEqual(pushes, ["/search?q=rye&in=items"]);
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

  test("F-47: the popover adds no Tab stops; ↓ reaches Photo and Scan", async () => {
    window.localStorage.setItem(
      "ca.search.recents:viewer-1",
      JSON.stringify(OPENED),
    );
    await act(async () => root.render(<Shell lists={false} />));
    await act(async () => field()?.focus());
    const pop = host.querySelector('[data-slot="header-search-popover"]');
    assert.ok(pop);
    const stops = [...pop.querySelectorAll<HTMLElement>("a, button")].filter(
      (element) => element.tabIndex >= 0,
    );
    assert.deepEqual(
      stops.map((element) => element.textContent),
      [],
      "Tab leaves the field for the page",
    );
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
    await key("ArrowDown");
    const active = input.getAttribute("aria-activedescendant");
    assert.ok(active);
    assert.equal(
      host.querySelector(`#${CSS.escape(active)}`)?.textContent,
      "Photo",
    );
    await key("ArrowDown");
    await key("Enter");
    assert.deepEqual(pushes, ["/search?with=scan"]);
    window.localStorage.clear();
  });

  const footLabels = () =>
    [
      ...host.querySelectorAll<HTMLAnchorElement>(
        '[data-slot="header-search-popover"] a[href^="/search?with="]',
      ),
    ].map((link) => link.textContent);

  const caps = (imageSearch: boolean, labelRead: boolean) =>
    ({ ...ALL_ON, imageSearch, labelRead }) as Capabilities;

  for (const [name, value, expected] of [
    ["both features off", caps(false, false), ["Scan"]],
    ["image search alone", caps(true, false), ["Photo", "Scan"]],
    ["label reading alone", caps(false, true), ["Photo", "Scan"]],
    ["capabilities not yet known", null, ["Scan"]],
  ] as const) {
    test(`F-275: the foot with ${name} offers ${expected.join(" and ")}`, async () => {
      capabilities = value;
      await act(async () => root.render(<Shell lists={false} />));
      await act(async () => field()?.focus());
      assert.deepEqual(footLabels(), expected);
    });
  }

  test("F-275: ↓ skips a hidden Photo, from the field straight to Scan", async () => {
    capabilities = caps(false, false);
    await act(async () => root.render(<Shell lists={false} />));
    await act(async () => field()?.focus());
    const input = field();
    assert.ok(input);
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
      );
    });
    const active = input.getAttribute("aria-activedescendant");
    assert.ok(active);
    assert.equal(
      host.querySelector(`#${CSS.escape(active)}`)?.textContent,
      "Scan",
    );
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    assert.deepEqual(pushes, ["/search?with=scan"]);
  });

  test("F-48: focus leaving the search closes the popover", async () => {
    await act(async () => root.render(<Shell lists={false} />));
    const outside = document.createElement("button");
    document.body.appendChild(outside);
    await act(async () => field()?.focus());
    assert.ok(host.querySelector('[data-slot="header-search-popover"]'));
    await act(async () => outside.focus());
    assert.equal(
      host.querySelector('[data-slot="header-search-popover"]'),
      null,
    );
  });

  test("F-49: Escape closes (not the field's own clear), then leaves the field", async () => {
    await act(async () => root.render(<Shell lists={false} />));
    await act(async () => field()?.focus());
    await typeInto("rye");
    const input = field();
    assert.ok(input);
    const pressEscape = async () => {
      const event = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      });
      await act(async () => {
        input.dispatchEvent(event);
      });
      return event;
    };
    const first = await pressEscape();
    assert.equal(first.defaultPrevented, true, "the words stay");
    assert.equal(
      host.querySelector('[data-slot="header-search-popover"]'),
      null,
    );
    assert.equal(document.activeElement, input);
    await pressEscape();
    assert.notEqual(document.activeElement, input, "J/K and / are the page's");
  });

  test("F-50: Return leaves the field, so J and K are the results'", async () => {
    await act(async () => root.render(<Shell lists={false} />));
    await act(async () => field()?.focus());
    await typeInto("home");
    const input = field();
    assert.ok(input);
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    assert.deepEqual(pushes, ["/search?q=home"]);
    assert.notEqual(document.activeElement, input);
  });

  test("F-137: a page can claim the field to search itself", async () => {
    const queries: string[] = [];
    const onQuery = (query: string) => {
      queries.push(query);
    };
    await act(async () =>
      root.render(
        <DesktopHeaderProvider>
          <DesktopHeader scrollerRef={{ current: null }} />
          <DesktopHeaderContent
            title="Every place, ranked"
            search={{ placeholder: "Search this list", onQuery }}
          />
        </DesktopHeaderProvider>,
      ),
    );
    assert.equal(field()?.placeholder, "Search this list");
    await act(async () => field()?.focus());
    assert.equal(
      host.querySelector('[data-slot="header-search-popover"]'),
      null,
      "no popover: the page is the result",
    );
    await typeInto("copper");
    assert.deepEqual(queries, ["copper"]);
    const input = field();
    assert.ok(input);
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    assert.deepEqual(pushes, [], "Return stays on the page");
    const clear = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Clear search"]',
    );
    assert.ok(clear);
    await act(async () => clear.click());
    assert.deepEqual(queries, ["copper", ""]);
    await typeInto("rye");
    await act(async () => root.render(<Shell lists={false} />));
    assert.equal(field()?.value, "", "leaving drops the page's words");
    assert.equal(field()?.placeholder, HEADER_SEARCH_LABEL);
  });

  test("F-235: a shelf that claims the field shows its ?search= words, and its Clear empties them", async () => {
    params = new URLSearchParams("search=barolo");
    const shelf = (n: number) => (
      <DesktopHeaderProvider>
        <DesktopHeader scrollerRef={{ current: null }} />
        <DesktopHeaderContent
          title={`Home Cellar ${n}`}
          search={{ placeholder: "Search Home Cellar", onQuery: () => {} }}
        />
      </DesktopHeaderProvider>
    );
    await act(async () => root.render(shelf(1)));
    assert.equal(field()?.value, "barolo", "seeded from the shelf's query");
    // The shelf's own Clear search drops ?search=.
    params = new URLSearchParams();
    await act(async () => root.render(shelf(2)));
    assert.equal(field()?.value, "", "the shelf's Clear empties the field");
  });

  test("F-235: a list page's own query reaches the field through the header", async () => {
    const list = (query: string) => (
      <DesktopHeaderProvider>
        <DesktopHeader scrollerRef={{ current: null }} />
        <DesktopHeaderContent
          title="Every place, ranked"
          search={{ placeholder: "Search this list", onQuery: () => {}, query }}
        />
      </DesktopHeaderProvider>
    );
    await act(async () => root.render(list("copper")));
    assert.equal(field()?.value, "copper", "seeded from the list's query");
    await act(async () => root.render(list("")));
    assert.equal(field()?.value, "", "the list's Clear empties the field");
  });

  test("F-235: a screen's own query seeds the field and its Clear empties it; its echo of a keystroke never rewinds the field", async () => {
    const sent: string[] = [];
    const page = (query: string) => (
      <HeaderSearch
        placeholder="Search this list"
        query={query}
        onQuery={(words) => {
          sent.push(words);
        }}
      />
    );
    const press = (text: string) =>
      act(async () => {
        const input = host.querySelector<HTMLInputElement>("input");
        assert.ok(input);
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )?.set?.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    const shown = () => host.querySelector<HTMLInputElement>("input")?.value;
    await act(async () => root.render(page("rye")));
    assert.equal(shown(), "rye", "seeded from the list's query");
    await press("ryes");
    await press("ryest");
    assert.deepEqual(sent, ["ryes", "ryest"]);
    // A screen that answers late echoes an older keystroke: not a change.
    await act(async () => root.render(page("ryes")));
    assert.equal(shown(), "ryest", "an echo does not rewind the field");
    await act(async () => root.render(page("ryest")));
    assert.equal(shown(), "ryest");
    // The list's own Clear search.
    await act(async () => root.render(page("")));
    assert.equal(shown(), "", "the list's Clear empties the field");
  });

  test("F-45: the title's neighbour sits after the title, not in back", async () => {
    await act(async () =>
      root.render(
        <DesktopHeaderProvider>
          <DesktopHeader scrollerRef={{ current: null }} />
          <DesktopHeaderContent
            back={<button type="button">Back</button>}
            title="Cellars"
            beside={<span data-testid="segments">Cellars Recipes</span>}
          />
        </DesktopHeaderProvider>,
      ),
    );
    const lead = host.querySelector("h1")?.closest("[data-slot=header-lead]");
    assert.ok(lead);
    const order = [...lead.querySelectorAll("button, h1, [data-testid]")].map(
      (element) => element.tagName,
    );
    assert.deepEqual(order, ["BUTTON", "H1", "SPAN"]);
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

describe("arriving at Search (V3-17)", () => {
  const arrive = async (query: string) => {
    pathname = "/search";
    params = new URLSearchParams(query);
    await act(async () => root.render(<HeaderSearch />));
    return document.activeElement === field();
  };
  const popover = () =>
    host.querySelector('[data-slot="header-search-popover"]');

  test("nothing asked: the field has the focus, and Recent stays closed", async () => {
    assert.equal(await arrive(""), true);
    assert.equal(popover(), null);
    await typeInto("sotol");
    assert.ok(popover(), "words open it, as anywhere");
  });

  test("results, a scan or a barcode keep the focus where it was", async () => {
    for (const query of ["q=sotol", "with=scan", "barcode=012345678905"]) {
      assert.equal(await arrive(query), false, query);
    }
  });

  test("a field the person is in keeps the focus", async () => {
    const other = document.createElement("input");
    document.body.append(other);
    other.focus();
    await arrive("");
    assert.equal(document.activeElement, other);
  });
});
