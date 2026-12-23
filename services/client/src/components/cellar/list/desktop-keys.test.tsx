/**
 * The desktop cellar, mounted (desktop-cellar-04 to -07): the keys reach the
 * list through the app element's dispatcher (`handleAppKey`), never the
 * document. Arrows select, Space opens the pane with C2's `ItemPane` and
 * Enter the page (FR-2), Esc closes the pane, Backspace clears the
 * selection; a click on a tile opens the pane instead of leaving for the
 * page.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/c1/items" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
// Desktop: every `min-width` query matches.
window.matchMedia = ((query: string) => ({
  matches: query.includes("min-width"),
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;
Element.prototype.scrollIntoView = () => {};

const pushed: string[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: (href: string) => pushed.push(href),
    replace: () => {},
    refresh: () => {},
    back: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/cellars/c1/items",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("next/image", () => ({
  default: (props: { alt: string }) => <span data-alt={props.alt} />,
}));
/** The writes the keys send, by operation name (F-144). */
const sent: { op: string; vars: Record<string, unknown> }[] = [];
const opName = (doc: unknown): string =>
  (doc as { definitions?: { name?: { value?: string } }[] }).definitions?.[0]
    ?.name?.value ?? "";
mock.module("urql", () => ({
  useQuery: ({
    query,
    variables,
    pause,
  }: {
    query: unknown;
    variables: { itemId?: string };
    pause?: boolean;
  }) => {
    const op = opName(query);
    if ((op !== "CellarListMyReview" && op !== "CellarTableMyReview") || pause)
      return [{ data: undefined, fetching: false }, () => {}];
    const myReview =
      variables.itemId === "i3"
        ? { __typename: "ItemReview", id: "r3", score: 4, text: null }
        : null;
    return [
      {
        fetching: false,
        data: {
          item: {
            __typename: "QueryItemSuccess",
            data: { __typename: "Beer", id: variables.itemId, myReview },
          },
        },
      },
      () => {},
    ];
  },
  useMutation: (doc: unknown) => [
    {},
    async (vars: Record<string, unknown>) => {
      sent.push({ op: opName(doc), vars });
      return { data: undefined };
    },
  ],
  useClient: () => ({}),
}));
/** What the shelf hands the desktop header (F-73). */
let headerSearch: unknown;
mock.module("@/components/shell/DesktopHeader", () => ({
  DesktopHeaderContent: (props: { search?: unknown }) => {
    headerSearch = props.search;
    return null;
  },
}));
const { useKeepUp } = await import("@/components/pour/rate-pour");
// C2's pane, as a stand-in: this test is about the list's keys, not its body.
mock.module("@/components/item/ItemPane", () => ({
  ItemPane: ({ itemId }: { itemId: string }) => {
    const keepUp = useKeepUp();
    return (
      <div data-testid="item-pane" data-item={itemId}>
        <button
          type="button"
          data-testid="finish"
          onClick={() => keepUp?.("f", <p data-testid="kept" />)}
        />
      </div>
    );
  },
  ItemPaneMenu: () => null,
  useItemPaneSource: () => ({ state: { phase: "loading" }, refresh: () => {} }),
}));

// happy-dom's Web Animations reject on cancel: motion jumps to its end.
const { MotionGlobalConfig } = await import("motion/react");
MotionGlobalConfig.skipAnimations = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { NuqsTestingAdapter } = await import("nuqs/adapters/testing");
const { handleAppKey } = await import("@/components/app/overlays/app-keys");
const { TooltipProvider } = await import("@/components/ui/tooltip");
const { CellarList } = await import("./CellarList");
type Bottle = Parameters<typeof CellarList>[0]["bottles"][number];

const bottle = (i: number): Bottle => ({
  key: `b${i}`,
  itemId: `i${i}`,
  type: "BEER",
  name: `Demo Ale ${i}`,
  maker: "Demo Brewing",
  year: null,
  makerId: null,
  style: "Pale ale",
  photoUrl: null,
  photoPlaceholder: null,
  plate: null,
  rating: i === 3 ? 4 : null,
  publicScore: null,
  publicCount: null,
  favorite: false,
  open: false,
  percent: 100,
  count: 1,
  match: null,
  note: null,
  noteDate: null,
  addedAt: null,
  href: `/cellars/c1/beers/b${i}`,
});

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const showList = (ids: number[]) =>
  act(async () =>
    root.render(
      <TooltipProvider>
        <NuqsTestingAdapter hasMemory>
          <CellarList
            source={{ kind: "cellar", id: "c1", name: "Home" }}
            bottles={ids.map(bottle)}
            bottleCount={ids.length}
            capped={false}
            search=""
            status="in-cellar"
            statusCounts={{
              "in-cellar": ids.length,
              finished: 0,
              all: ids.length,
            }}
            needsDetails={0}
            canEdit
          />
        </NuqsTestingAdapter>
      </TooltipProvider>,
    ),
  );

beforeEach(async () => {
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await showList([1, 2, 3]);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const press = async (key: string) => {
  await act(async () => {
    handleAppKey(
      {
        key,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        target: document.body,
        preventDefault: () => {},
      },
      {
        navigate: () => {},
        openKeys: () => {},
        focusSearch: () => false,
      },
      { armed: false },
    );
  });
};

const selected = () =>
  container.querySelector("[data-selected]")?.getAttribute("data-key") ?? null;
const pane = () => container.querySelector('[data-slot="desktop-pane"]');

describe("desktop cellar keys (MC-sel)", () => {
  test("J/K and arrows select, Space opens the pane, Enter the page (FR-2), Esc closes then clears", async () => {
    pushed.length = 0;
    assert.equal(selected(), null);
    await press("j");
    assert.equal(selected(), "b1");
    assert.equal(
      container.querySelector("[data-selected]")?.getAttribute("data-selected"),
      "keyboard",
    );
    await press("ArrowRight");
    assert.equal(selected(), "b2");
    await press("k");
    assert.equal(selected(), "b1");
    assert.equal(pane(), null, "moving only selects");
    // VK-4: the pane's box takes no room, nor its margin, while it is empty.
    const list = container.querySelector('[data-slot="cellar-list"]');
    assert.match(
      list?.querySelector(":scope > div:empty")?.className ?? "",
      /(^| )empty:hidden( |$)/,
    );

    await press("Enter");
    assert.deepEqual(
      pushed,
      ["/cellars/c1/beers/b1?from=c1&sort=a-z"],
      "Enter opens the page, not the pane",
    );
    assert.equal(pane(), null);
    pushed.length = 0;

    await press(" ");
    assert.ok(pane(), "Space opens the pane");
    assert.ok(container.querySelector('[data-testid="item-pane"]'));
    assert.equal(pane()?.getAttribute("aria-label"), "Demo Ale 1");
    await press("j");
    assert.equal(selected(), "b2", "J moves the pane along");
    assert.equal(pane()?.getAttribute("aria-label"), "Demo Ale 2");

    await press("Enter");
    assert.deepEqual(pushed, ["/cellars/c1/beers/b2?from=c1&sort=a-z"]);

    await press("Escape");
    assert.equal(pane(), null, "Esc closes the pane");
    assert.equal(selected(), "b2", "the selection stays");
    await press("Escape");
    assert.equal(selected(), null, "a second Esc clears it");
  });

  test("F-277 (FR-24): focus follows J/K from a tabbed-to tile, Space on it opens the pane, Esc returns focus to the tile", async () => {
    const tileOf = () =>
      document.activeElement?.closest("[data-key]")?.getAttribute("data-key") ??
      null;
    const link = container.querySelector<HTMLAnchorElement>(
      '[data-key="b1"] a[href]',
    );
    assert.ok(link);
    await act(async () => link.focus());
    assert.equal(selected(), "b1", "the tabbed-to tile is the ring's tile");
    const pressOn = async (key: string) => {
      const target = document.activeElement ?? document.body;
      await act(async () => {
        const event = new KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
        });
        target.dispatchEvent(event);
        if (event.defaultPrevented) return;
        handleAppKey(
          { key, metaKey: false, ctrlKey: false, altKey: false, target },
          { navigate: () => {}, openKeys: () => {}, focusSearch: () => false },
          { armed: false },
        );
      });
    };
    await pressOn("j");
    assert.equal(selected(), "b2");
    assert.equal(tileOf(), "b2", "focus moved with the ring");
    await pressOn(" ");
    assert.equal(pane()?.getAttribute("aria-label"), "Demo Ale 2");
    (document.activeElement as HTMLElement | null)?.blur();
    await press("Escape");
    assert.equal(pane(), null);
    assert.equal(tileOf(), "b2", "Esc hands focus back to the tile");
  });

  test("H favourites the selected bottle; F and 1 to 5 are gone (L5-22)", async () => {
    sent.length = 0;
    await press("h");
    assert.deepEqual(sent, [], "nothing selected: nothing sent");
    await press("j");
    await press("f");
    await press("4");
    assert.deepEqual(sent, [], "F and 4 send nothing");
    await press("h");
    assert.deepEqual(sent.at(-1), {
      op: "SetItemFavorite",
      vars: { itemId: "i1", type: "BEER", favorited: true },
    });
  });

  test("a click on a tile opens the pane, not the page", async () => {
    pushed.length = 0;
    const link = container.querySelector<HTMLAnchorElement>(
      '[data-key="b2"] a[data-slot="link"]',
    );
    assert.ok(link);
    await act(async () => link.click());
    assert.equal(selected(), "b2");
    assert.ok(pane());
    assert.deepEqual(pushed, []);
  });

  test("R-446: a bottle that leaves the list takes the pane, not what its Finished left up", async () => {
    await act(async () =>
      container
        .querySelector<HTMLAnchorElement>('[data-key="b2"] a[data-slot="link"]')
        ?.click(),
    );
    await act(async () =>
      container.querySelector<HTMLElement>('[data-testid="finish"]')?.click(),
    );
    await showList([1, 3]);
    assert.equal(pane() === null, true);
    assert.ok(container.querySelector('[data-testid="kept"]'));
  });

  test("R-451: once it has had bottles, an empty list isn't empty yet", async () => {
    await showList([]);
    assert.match(container.textContent ?? "", /Nothing in Home/);
    assert.doesNotMatch(container.textContent ?? "", / yet/);
  });

  test("H-67: a press that selects a tile never scrolls it; the pane opening does", async () => {
    const scrolled: string[] = [];
    const was = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function scrollIntoView(this: Element) {
      scrolled.push(this.id);
    };
    try {
      const link = container.querySelector<HTMLAnchorElement>(
        '[data-key="b2"] a[data-slot="link"]',
      );
      assert.ok(link);
      // The press focuses the link before the release makes a click of it.
      await act(async () => link.focus());
      assert.equal(selected(), "b2");
      assert.deepEqual(scrolled, [], "the tile stays under the pointer");
      await act(async () => link.click());
      assert.ok(pane());
      assert.equal(scrolled.length, 1, "kept in view beside the pane");
    } finally {
      Element.prototype.scrollIntoView = was;
    }
  });

  test("H-81: a tile in view at a desk stays put: only a bar over it asks for room", async () => {
    const tile = container.querySelector('[data-slot="cellar-list-tile"]');
    const shelf = container.querySelector('[data-slot="cellar-list"]');
    assert.match(tile?.className ?? "", /(^| )md:scroll-mt-4( |$)/);
    assert.equal(shelf?.hasAttribute("data-picking"), false);
    await press("j");
    await press("x");
    assert.equal(shelf?.hasAttribute("data-picking"), true);
    await press("Escape");
  });

  test("V1-23: the bulk bar sticks while ticking, and only then", async () => {
    const top = () =>
      container.querySelector('[data-slot="cellar-select-bar"]')?.parentElement
        ?.className ?? "";
    assert.equal(top(), "");
    await press("j");
    await press("x");
    assert.match(top(), /\bsticky -top-4 z-20\b/);
    await press("Escape");
    assert.equal(top(), "");
  });

  test("X ticks the selection into the bulk bar, Shift-click a run, Esc clears", async () => {
    const bar = () =>
      container.querySelector('[data-slot="cellar-select-bar"]');
    assert.equal(bar(), null);
    await press("j");
    await press("x");
    assert.equal(bar()?.getAttribute("aria-label"), "1 selected");
    assert.ok(
      container.querySelector('[data-slot="cellar-list-toolbar"]'),
      "the filter bar goes on working under it (Select-phone, S1)",
    );
    const link = container.querySelector<HTMLAnchorElement>(
      '[data-key="b3"] a[data-slot="link"]',
    );
    assert.ok(link);
    await act(async () => {
      link.dispatchEvent(
        new MouseEvent("click", { bubbles: true, shiftKey: true, button: 0 }),
      );
    });
    assert.equal(bar()?.getAttribute("aria-label"), "3 selected");
    assert.equal(pane(), null, "ticking never opens the pane");
    await press("Escape");
    assert.equal(bar(), null);
  });

  test("R-413: a shift-press on a row's box doesn't stretch the text selection", async () => {
    await press("t");
    const label = container.querySelector(
      '[data-slot="cellar-table-row"][data-key="b2"] label',
    );
    assert.ok(label);
    const down = (shiftKey: boolean) =>
      label.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          shiftKey,
        }),
      );
    assert.equal(down(true), false, "prevented: the browser keeps the click");
    assert.equal(down(false), true);
  });

  test("F-262 (FR-24, walk-b N6): Esc out of select mode returns focus to Select, never <body>", async () => {
    await press("j");
    await press("x");
    const all = container.querySelector<HTMLButtonElement>(
      '[data-slot="cellar-select-all"]',
    );
    assert.ok(all);
    all.focus();
    assert.equal(document.activeElement, all);
    await press("Escape");
    assert.equal(
      container.querySelector('[data-slot="cellar-select-bar"]'),
      null,
    );
    const select = container.querySelector('[data-slot="cellar-select"]');
    assert.ok(select);
    assert.equal(document.activeElement, select, "focus is on Select");
  });

  test("F-262 (FR-24, walk-b N5): the no-match Clear search sends focus to the header's field", async () => {
    // The header is the shell's (stubbed here): its field, as it is drawn.
    const header = document.createElement("div");
    header.setAttribute("data-slot", "header-search");
    const field = document.createElement("input");
    field.setAttribute("role", "combobox");
    header.append(field);
    document.body.append(header);
    try {
      await act(async () =>
        root.render(
          <TooltipProvider>
            <NuqsTestingAdapter hasMemory searchParams="?search=zzz">
              <CellarList
                source={{ kind: "cellar", id: "c1", name: "Home" }}
                bottles={[]}
                bottleCount={0}
                capped={false}
                search="zzz"
                status="in-cellar"
                statusCounts={{ "in-cellar": 3, finished: 0, all: 3 }}
                needsDetails={0}
                canEdit
              />
            </NuqsTestingAdapter>
          </TooltipProvider>,
        ),
      );
      const clear = [...container.querySelectorAll("button")].find(
        (b) => b.textContent === "Clear search",
      );
      assert.ok(clear, "the no-match state offers Clear search");
      clear.focus();
      await act(async () => clear.click());
      assert.equal(document.activeElement, field, "focus is on the field");
    } finally {
      header.remove();
    }
  });

  test("F-212 (V2-fid-19): the selection bar runs Move, Add to list, then Finish (A392)", async () => {
    await press("j");
    await press("x");
    const order = [
      ...container.querySelectorAll(
        '[data-slot="cellar-select-bar"] [data-slot^="cellar-select-"]',
      ),
    ]
      .map((el) => el.getAttribute("data-slot"))
      .filter((slot) =>
        ["move", "finish", "list"].some(
          (name) => slot === `cellar-select-${name}`,
        ),
      );
    assert.deepEqual(order, [
      "cellar-select-move",
      "cellar-select-list",
      "cellar-select-finish",
    ]);
    await press("Escape");
  });

  test("DESK-40: on tiles down goes a row down, right to the next tile", async () => {
    // Two columns: b1 b2 over b3.
    const at: Record<string, [number, number]> = {
      b1: [0, 0],
      b2: [0, 200],
      b3: [300, 0],
    };
    const real = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const [top, left] = at[this.getAttribute("data-key") ?? ""] ?? [0, 0];
      return { top, left } as DOMRect;
    };
    try {
      await press("j");
      await press("ArrowDown");
      assert.equal(selected(), "b3");
      await press("ArrowDown");
      assert.equal(selected(), "b3", "the last row stays");
      await press("ArrowUp");
      assert.equal(selected(), "b1");
      await press("ArrowRight");
      assert.equal(selected(), "b2");
      await press("ArrowDown");
      assert.equal(selected(), "b3", "the nearest across");
    } finally {
      Element.prototype.getBoundingClientRect = real;
    }
  });

  test("CELLAR-27, DESK-41: the table is remembered, and Arrange names its sort", async () => {
    await press("t");
    assert.equal(window.localStorage.getItem("ca.cellar.view"), "rows");
    const arrange = () =>
      container.querySelector('[data-slot="cellar-arrange"]')?.textContent;
    assert.equal(arrange(), "A–Z");
    const rating = [
      ...container.querySelectorAll<HTMLElement>("th[scope=col] button"),
    ].find((b) => b.textContent === "Rating");
    await act(async () => rating?.click());
    assert.equal(arrange(), "Rating");

    // Another cellar, or this one again, opens as the table.
    const again = document.createElement("div");
    document.body.append(again);
    const second = createRoot(again);
    await act(async () =>
      second.render(
        <TooltipProvider>
          <NuqsTestingAdapter hasMemory>
            <CellarList
              source={{ kind: "cellar", id: "c2", name: "Lake" }}
              bottles={[bottle(1)]}
              bottleCount={1}
              capped={false}
              search=""
              status="in-cellar"
              statusCounts={{ "in-cellar": 1, finished: 0, all: 1 }}
              needsDetails={0}
              canEdit
            />
          </NuqsTestingAdapter>
        </TooltipProvider>,
      ),
    );
    assert.ok(again.querySelector('[data-slot="cellar-table"]'));
    await act(async () => second.unmount());
    again.remove();
  });

  test("DESK-8: Arrange's popover is never taller than its room, and scrolls", async () => {
    await act(async () =>
      container
        .querySelector<HTMLElement>('[data-slot="cellar-arrange"]')
        ?.click(),
    );
    const popover = document.querySelector('[data-slot="anchored-popover"]');
    assert.match(
      popover?.className ?? "",
      /max-h-\(--radix-popover-content-available-height\).*overflow-y-auto/,
    );
  });

  test("the pane counts no place among tiles", async () => {
    await act(async () =>
      root.render(
        <TooltipProvider>
          <NuqsTestingAdapter hasMemory>
            <CellarList
              source={{ kind: "cellar", id: "c1", name: "Home" }}
              bottles={[1, 2, 3].map((i) => ({ ...bottle(i), count: 2 }))}
              bottleCount={6}
              capped={false}
              search=""
              status="in-cellar"
              statusCounts={{ "in-cellar": 6, finished: 0, all: 6 }}
              needsDetails={0}
              canEdit
            />
          </NuqsTestingAdapter>
        </TooltipProvider>,
      ),
    );
    await press("t");
    await press("j");
    await press("j");
    await press(" ");
    assert.ok(pane(), "the pane opens");
    assert.doesNotMatch(pane()?.textContent ?? "", /\d of \d/);
    await press("t");
    assert.doesNotMatch(pane()?.textContent ?? "", /\d of \d/);
  });

  test("T shows the table, sortable by its heads", async () => {
    await press("t");
    const table = container.querySelector('[data-slot="cellar-table"]');
    assert.ok(table, "T switches to the table");
    const heads = [...container.querySelectorAll("th[scope=col]")].map(
      (th) => th.textContent,
    );
    assert.deepEqual(heads.slice(1, 8), [
      "Name",
      "Kind",
      "Vintage",
      "Maker",
      "Rating",
      "Left",
      "Added",
    ]);
    const nameHead = [
      ...container.querySelectorAll("th[scope=col] button"),
    ].find((b) => b.textContent === "Name") as HTMLButtonElement | undefined;
    assert.ok(nameHead);
    await act(async () => nameHead.click());
    assert.equal(
      nameHead.closest("th")?.getAttribute("aria-sort"),
      "ascending",
    );
    await press("t");
  });
  test("F-143 (H5C-sel-1, FR-2): the keys dialog says Enter opens the page and Space the pane, never Enter the pane", async () => {
    const { usePageKeyGroups } =
      await import("@/components/app/overlays/app-keys");
    let groups: readonly {
      title: string;
      rows: readonly { keys: string; does: string }[];
    }[] = [];
    function Probe() {
      groups = usePageKeyGroups();
      return null;
    }
    const probe = document.createElement("div");
    const probeRoot = createRoot(probe);
    await act(async () => probeRoot.render(<Probe />));
    const enter = groups.flatMap((g) =>
      g.rows.filter((row) => row.keys === "Enter").map((row) => row.does),
    );
    await act(async () => probeRoot.unmount());
    assert.ok(enter.length > 0, "Enter is listed");
    assert.ok(
      enter.every((does) => does === "Open the page"),
      `Enter is listed as: ${enter.join(" / ")}`,
    );
  });

  test("F-73 / F-211: one search field, the header's, keeps the Cellars scope and searches this cellar", async () => {
    const config = headerSearch as {
      scope?: string;
      placeholder?: string;
      onQuery?: (query: string) => void;
    };
    assert.equal(config.scope, "cellars");
    assert.equal(config.placeholder, "Search Home", "the board's field");
    assert.equal(
      typeof config.onQuery,
      "function",
      "the header field searches the shelf itself",
    );
    assert.equal(
      container.querySelector('[aria-label="Search this cellar"]'),
      null,
      "no second search field in the toolbar on desktop",
    );
  });

  test("F-70: Move to → New cellar… opens the dialog in place, no link away", async () => {
    pushed.length = 0;
    await press("j");
    await press("x");
    const trigger = container.querySelector<HTMLButtonElement>(
      '[data-slot="cellar-select-move"]',
    );
    assert.ok(trigger);
    await act(async () => trigger.click());
    const item = document.querySelector<HTMLElement>(
      '[data-slot="cellar-select-new-cellar"]',
    );
    assert.ok(item, "Move to offers New cellar");
    assert.equal(
      document.querySelector('a[href="/cellars/add"]'),
      null,
      "no link to /cellars/add",
    );
    await act(async () => {
      item.click();
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    assert.ok(
      document.querySelector('[data-slot="new-cellar-sheet"]'),
      "the New cellar dialog opens",
    );
    assert.deepEqual(pushed, [], "the shelf stays");
    assert.equal(
      container
        .querySelector('[data-slot="cellar-select-bar"]')
        ?.getAttribute("aria-label"),
      "1 selected",
      "the selection is kept for the move",
    );
  });

  test("F-68: the table's Rating cell edits in place: arrows by halves, Enter saves, Esc cancels", async () => {
    sent.length = 0;
    await press("t");
    const rate = (key: string) =>
      container.querySelector<HTMLButtonElement>(
        `[data-key="${key}"] [data-slot="cellar-table-rate"]`,
      );
    const editor = () =>
      container.querySelector<HTMLElement>(
        '[data-slot="cellar-table-rate-edit"]',
      );
    const key = async (target: HTMLElement, name: string) => {
      await act(async () => {
        target.dispatchEvent(
          new KeyboardEvent("keydown", { key: name, bubbles: true }),
        );
      });
    };
    const b1 = rate("b1");
    assert.ok(b1);
    assert.equal(b1.getAttribute("aria-label"), "Rate Demo Ale 1");
    await act(async () => b1.click());
    const slider = editor();
    assert.ok(slider, "a click opens the editor");
    assert.equal(slider.getAttribute("aria-valuetext"), "Not rated");
    for (let i = 0; i < 7; i += 1) await key(slider, "ArrowRight");
    assert.equal(slider.getAttribute("aria-valuenow"), "3.5");
    await key(slider, "ArrowLeft");
    assert.equal(slider.getAttribute("aria-valuenow"), "3");
    await key(slider, "Escape");
    assert.equal(editor(), null, "Esc cancels");
    assert.deepEqual(sent, [], "a cancel sends nothing");

    const again = rate("b1");
    assert.ok(again);
    await act(async () => again.click());
    const next = editor();
    assert.ok(next);
    for (let i = 0; i < 9; i += 1) await key(next, "ArrowUp");
    assert.equal(next.getAttribute("aria-valuenow"), "4.5");
    await key(next, "Enter");
    assert.equal(editor(), null, "Enter saves and closes");
    assert.equal(sent.at(-1)?.op, "AddItemReview");
    assert.equal(
      (sent.at(-1)?.vars.input as { score?: number } | undefined)?.score,
      4.5,
    );
    await press("t");
  });

  test("F-72: Backspace clears a rating in the table, and Enter removes it", async () => {
    sent.length = 0;
    await press("t");
    const button = container.querySelector<HTMLButtonElement>(
      '[data-key="b3"] [data-slot="cellar-table-rate"]',
    );
    assert.ok(button);
    await act(async () => button.click());
    const slider = container.querySelector<HTMLElement>(
      '[data-slot="cellar-table-rate-edit"]',
    );
    assert.ok(slider);
    assert.equal(slider.getAttribute("aria-valuenow"), "4");
    await act(async () => {
      slider.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Backspace", bubbles: true }),
      );
    });
    assert.equal(slider.getAttribute("aria-valuetext"), "Not rated");
    await act(async () => {
      slider.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    assert.deepEqual(sent.at(-1), {
      op: "DeleteItemReview",
      vars: { itemId: "i3", type: "BEER", reviewId: "r3" },
    });
    await press("t");
  });

  test("F-209: closing the table's rating editor (Esc or Enter) returns focus to that row's rating button", async () => {
    sent.length = 0;
    await press("t");
    const rate = () =>
      container.querySelector<HTMLButtonElement>(
        '[data-key="b1"] [data-slot="cellar-table-rate"]',
      );
    const editor = () =>
      container.querySelector<HTMLElement>(
        '[data-slot="cellar-table-rate-edit"]',
      );
    const key = async (target: HTMLElement, name: string) => {
      await act(async () => {
        target.dispatchEvent(
          new KeyboardEvent("keydown", { key: name, bubbles: true }),
        );
      });
    };
    // A page in a background tab paints no frames, so a refocus deferred to
    // the next animation frame never lands (V2-a-2). Focus must return with
    // the commit that closes the editor.
    // Frames are held back while the editor closes, then flushed.
    const raf = window.requestAnimationFrame;
    const held: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (callback) => {
      held.push(callback);
      return held.length;
    };
    try {
      for (const close of ["Escape", "Enter"]) {
        await reopenAndClose(close);
      }
    } finally {
      window.requestAnimationFrame = raf;
      for (const callback of held.splice(0)) callback(0);
    }
    await press("t");
    async function reopenAndClose(close: string) {
      const open = rate();
      assert.ok(open);
      await act(async () => open.click());
      const slider = editor();
      assert.ok(slider, "the editor opens");
      assert.equal(document.activeElement, slider, "the editor takes focus");
      await key(slider, "ArrowRight");
      await key(slider, close);
      assert.equal(editor(), null, `${close} closes the editor`);
      const back = rate();
      assert.ok(back);
      assert.equal(
        document.activeElement,
        back,
        `after ${close}, focus is on the row's rating button, not <body>`,
      );
    }
  });
});

describe("the arrangement is kept on the device (V3-13)", () => {
  const writes: string[] = [];
  const mount = async (address = "", without?: { styles: string[] }) => {
    writes.length = 0;
    const host = document.createElement("div");
    document.body.append(host);
    const own = createRoot(host);
    await act(async () =>
      own.render(
        <TooltipProvider>
          <NuqsTestingAdapter
            hasMemory
            searchParams={address}
            onUrlUpdate={(event) => writes.push(event.queryString)}
          >
            <CellarList
              source={{ kind: "cellar", id: "c2", name: "Away" }}
              bottles={[1, 2, 3].map((i) => ({
                ...bottle(i),
                style: without?.styles[i - 1] ?? "Pale ale",
              }))}
              bottleCount={3}
              capped={false}
              search=""
              status="in-cellar"
              statusCounts={{ "in-cellar": 3, finished: 0, all: 3 }}
              needsDetails={0}
              canEdit
            />
          </NuqsTestingAdapter>
        </TooltipProvider>,
      ),
    );
    return {
      sort: () =>
        host
          .querySelector('[data-slot="cellar-arrange"]')
          ?.getAttribute("aria-label"),
      choose: async (label: string) => {
        await act(async () =>
          host
            .querySelector<HTMLElement>('[data-slot="cellar-arrange"]')
            ?.click(),
        );
        await act(async () =>
          document
            .querySelector<HTMLElement>(
              `[role="menuitemradio"][aria-label="${label}"]`,
            )
            ?.click(),
        );
        await act(async () => new Promise((r) => setTimeout(r, 400)));
      },
      done: async () => {
        await act(async () => own.unmount());
        host.remove();
      },
    };
  };

  test("a sort chosen in the sheet holds on the next shelf, until A to Z is chosen", async () => {
    const first = await mount();
    assert.equal(first.sort(), "Arrange: A–Z");
    await first.choose("My rating, best first");
    assert.equal(first.sort(), "Arrange: Top rated");
    await first.done();

    const next = await mount();
    assert.equal(next.sort(), "Arrange: Top rated");
    await next.choose("Name, A to Z");
    assert.equal(next.sort(), "Arrange: A–Z");
    await next.done();

    const last = await mount();
    assert.equal(last.sort(), "Arrange: A–Z");
    await last.done();
  });

  test("the address wins, and what this shelf can't offer is A to Z", async () => {
    window.localStorage.setItem("ca.cellar.sort", "style");
    const named = await mount("?sort=newest");
    assert.equal(named.sort(), "Arrange: Newest");
    await named.done();
    const oneOffs = await mount("", { styles: ["Porter", "Gose", "Helles"] });
    assert.equal(oneOffs.sort(), "Arrange: A–Z");
    await oneOffs.done();
  });

  test("activity is the server's order, so a kept one asks it", async () => {
    window.localStorage.setItem("ca.cellar.sort", "activity");
    const shelf = await mount();
    assert.equal(shelf.sort(), "Arrange: Activity");
    await act(async () => new Promise((r) => setTimeout(r, 100)));
    // The adapter reports one write twice; the app fetches once.
    assert.deepEqual([...new Set(writes)], ["?sort=activity"]);
    await shelf.done();
  });
});

test("⌘A on Highlights ticks every bottle of the list it turns into (R-359)", async () => {
  const many = Array.from({ length: 40 }, (_, i) => ({
    ...bottle(i + 10),
    favorite: i < 5,
    rating: i < 20 ? 5 : null,
    addedAt: "2026-01-01T00:00:00Z",
  }));
  await act(async () => root.unmount());
  root = createRoot(container);
  await act(async () =>
    root.render(
      <TooltipProvider>
        <NuqsTestingAdapter hasMemory searchParams="?sort=shelves">
          <CellarList
            source={{ kind: "cellar", id: "c1", name: "Home" }}
            bottles={many}
            bottleCount={40}
            capped={false}
            search=""
            status="in-cellar"
            statusCounts={{ "in-cellar": 40, finished: 0, all: 40 }}
            needsDetails={0}
            canEdit
          />
        </NuqsTestingAdapter>
      </TooltipProvider>,
    ),
  );
  assert.ok(container.querySelectorAll("h2").length > 1, "it is the shelves");
  await act(async () => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "a", metaKey: true, bubbles: true }),
    );
  });
  assert.equal(
    container
      .querySelector('[data-slot="cellar-select-bar"]')
      ?.getAttribute("aria-label"),
    "40 selected",
  );
});
