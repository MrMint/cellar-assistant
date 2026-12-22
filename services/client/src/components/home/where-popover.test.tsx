/**
 * Home-desktop `home-where` (DSA-14), driven through happy-dom: the where
 * popover hands focus back to its trigger after Escape or a pick (F-60,
 * W-a-8), the trigger keeps an outline (F-61, W-a-9), and "Search places" is
 * a field in the popover whose results pick in place (F-58, FR-6).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

window.matchMedia = ((query: string) =>
  ({
    matches: true,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }) as unknown as MediaQueryList) as typeof window.matchMedia;

const React = await import("react");
const { act, useState } = React;
const { createRoot } = await import("react-dom/client");
const { Client, Provider } = await import("urql");
const { fetchExchange } = await import("@urql/core");
const { WherePopover, whereOptions } =
  await import("@/app/(authenticated)/(home)/WherePopover");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
let searches: string[] = [];

const client = new Client({
  url: "http://localhost/graphql",
  exchanges: [fetchExchange],
  preferGetMethod: false,
  fetch: (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    searches.push(body.variables?.query);
    return new Response(
      JSON.stringify({
        data: {
          placeSearch: {
            __typename: "PlaceSearchConnection",
            edges: [
              {
                node: {
                  __typename: "Place",
                  id: "p-copper",
                  name: "Copper Still",
                  primaryCategory: "cocktail_bar",
                  locality: "Demo Town",
                },
              },
            ],
          },
        },
      }),
      { headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch,
});

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  searches = [];
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const CELLARS = [
  {
    id: "c-home",
    name: "Home Cellar",
    itemCount: 34,
    noun: "bottles" as const,
    with: [],
    home: true,
  },
  {
    id: "c-shed",
    name: "Shed",
    itemCount: 3,
    noun: "bottles" as const,
    with: [],
    home: false,
  },
];

const picks: unknown[] = [];

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <WherePopover
      open={open}
      onOpenChange={setOpen}
      anchor={
        <div data-testid="block">
          <button
            type="button"
            aria-haspopup="dialog"
            data-testid="trigger"
            onClick={() => setOpen(true)}
          >
            Home Cellar
          </button>
        </div>
      }
      cellars={CELLARS}
      selected="c-home"
      nowhere={false}
      onPickNowhere={() => {
        picks.push("nowhere");
        setOpen(false);
      }}
      location={null}
      onPickCellar={(cellar) => {
        picks.push(cellar.id);
        setOpen(false);
      }}
      onPickPlace={(place) => {
        picks.push(place);
        setOpen(false);
      }}
    />
  );
}

const frame = () =>
  new Promise<void>((resolve) => {
    // FocusScope hands focus back on a timeout, then the popover a frame on.
    setTimeout(() => requestAnimationFrame(() => resolve()), 20);
  });
const trigger = () =>
  document.querySelector<HTMLButtonElement>('[data-testid="trigger"]');
const options = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[role=option]"));
const popover = () => document.querySelector('[data-slot="where-popover"]');

const openIt = async () => {
  await act(async () =>
    root.render(
      <Provider value={client}>
        <Harness />
      </Provider>,
    ),
  );
  await act(async () => trigger()?.click());
  assert.ok(popover(), "the popover opens");
};

describe("WherePopover", () => {
  test("Escape closes it and focus goes back to the trigger (F-60, W-a-8)", async () => {
    await openIt();
    const inside = options()[0];
    inside?.focus();
    await act(async () => {
      inside?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    await act(frame);
    assert.equal(popover(), null);
    assert.equal(document.activeElement, trigger());
  });

  test("a pick closes it and focus goes back to the trigger (F-60)", async () => {
    await openIt();
    await act(async () => options()[1]?.click());
    await act(frame);
    assert.equal(popover(), null);
    assert.equal(document.activeElement, trigger());
  });

  test("Not at a place leads, and Home Cellar says its count (V3-5, V3-30)", async () => {
    await openIt();
    assert.deepEqual(
      options().map((option) => option.textContent),
      ["Not at a place", "Home Cellar34 bottles", "Shed3 bottles"],
    );
    picks.length = 0;
    await act(async () => options()[0]?.click());
    await act(frame);
    assert.deepEqual(picks, ["nowhere"]);
    assert.equal(document.activeElement, trigger());
  });

  test("the trigger keeps an outline once a cellar is picked (F-61, W-a-9)", async () => {
    await openIt();
    const block = document.querySelector('[data-testid="block"]');
    const classes = (block?.className ?? "").split(" ");
    assert.ok(classes.includes("[&>button]:border"), block?.className);
    assert.ok(classes.includes("[&>button]:border-edge-2"), block?.className);
  });

  test("where you are leads, then the places near you, then the other cellars (F-199)", () => {
    const cellar = (id: string, home = false) => ({
      id,
      name: id,
      itemCount: 1,
      noun: "bottles" as const,
      with: [],
      home,
    });
    const place = (id: string) => ({ id, name: id }) as never;
    const cellars = [
      cellar("Attic"),
      cellar("Basement"),
      cellar("Home", true),
      cellar("Office"),
    ];
    const places = [place("p1"), place("p2"), place("p3")];
    const ids = (selected: string | null) =>
      whereOptions({ cellars, places, selected }).map((o) =>
        o.kind === "cellar" ? o.cellar.id : o.place.id,
      );
    // Board home-where: Home Cellar picked, then the places, then the rest.
    assert.deepEqual(ids("Home"), [
      "Home",
      "p1",
      "p2",
      "p3",
      "Attic",
      "Basement",
      "Office",
    ]);
    assert.deepEqual(ids("Office"), [
      "Office",
      "p1",
      "p2",
      "p3",
      "Attic",
      "Basement",
      "Home",
    ]);
    assert.deepEqual(ids("p2"), [
      "p2",
      "p1",
      "p3",
      "Attic",
      "Basement",
      "Home",
      "Office",
    ]);
    // Nowhere picked: your home cellar leads.
    assert.equal(ids(null)[0], "Home");
  });

  test("eight cellars never push Search places out of the frame: the list scrolls (F-199)", async () => {
    await openIt();
    const list = document.querySelector(
      '[data-slot="where-popover"] [role=listbox]',
    );
    const classes = (list?.className ?? "").split(" ");
    assert.ok(classes.includes("max-h-80"), list?.className);
    assert.ok(classes.includes("overflow-y-auto"), list?.className);
    const content = popover()?.className.split(" ") ?? [];
    assert.ok(
      content.includes("max-h-(--radix-popover-content-available-height)"),
      popover()?.className,
    );
  });

  test("Search places is a field; its results pick in the popover (F-58, FR-6)", async () => {
    await openIt();
    assert.equal(
      document.querySelector('a[href^="/search"]'),
      null,
      "no link away to /search",
    );
    const field = document.querySelector<HTMLInputElement>(
      '[data-slot="where-popover"] input[type="search"]',
    );
    assert.ok(field, "a Search places field");
    assert.equal(field.getAttribute("aria-label"), "Search places");
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(field, "copper");
      field.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    assert.ok(searches.includes("copper"), JSON.stringify(searches));
    const found = options();
    assert.deepEqual(
      found.map((option) => option.textContent),
      ["Copper StillCocktail bar · Demo Town"],
    );
    picks.length = 0;
    await act(async () => found[0]?.click());
    assert.deepEqual(picks, [{ id: "p-copper", name: "Copper Still" }]);
    assert.equal(popover(), null);
  });
});
