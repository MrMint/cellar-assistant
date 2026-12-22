/**
 * MC-listpanels in a DOM (L27: render, keys, a11y names). Each panel is
 * standalone, props only: the Order popover's listbox, the More menu (the
 * owner's items only for the owner), the Filter panel's counts and toggles,
 * "No places match", the Compare pane (Swap them only when offered, Esc
 * closes), the Insights column's loading state, and Add a place's
 * multi-pick, which never offers or confirms an entry already on the list.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/tier-lists/tl-1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** Desktop: every `min-width` query matches. */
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

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/tier-lists/tl-1",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/lib/feedback", () => ({
  feedback: () => {},
  HapticOverlay: () => null,
}));
// F-102: the placement reads the list first, so its band step mounts after
// the dialog has opened (and after the dialog's opening focus has run).
mock.module("../pairwise/PairwisePlacement", () => ({
  PairwisePlacement: function Placement() {
    const [ready, setReady] = useState(false);
    useEffect(() => {
      const timer = setTimeout(() => setReady(true), 5);
      return () => clearTimeout(timer);
    }, []);
    return ready ? (
      <div role="radiogroup" aria-label="Band">
        {["Outstanding", "Very good"].map((name) => (
          // biome-ignore lint/a11y/useSemanticElements: the placement's own band rows are buttons with a radio role.
          <button key={name} type="button" role="radio" aria-checked={false}>
            {name}
          </button>
        ))}
      </div>
    ) : (
      <div role="status" aria-label="Reading your list" />
    );
  },
}));

// The compare pane is a DesktopPane now (F-103): no animations in a test DOM.
const { MotionGlobalConfig } = await import("motion/react");
MotionGlobalConfig.skipAnimations = true;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { NO_FILTER } = await import("../adapter");
const { ListSortPopover } = await import("./ListSortPopover");
const { ListMenu } = await import("./ListMenu");
const { ListFilterPanel, ListFilterNoMatch } =
  await import("./ListFilterPanel");
const { ComparePane } = await import("./ComparePane");
const { closeTopOnEscape } = await import("@/components/app/overlays/layers");
const { ListInsightsColumn } = await import("./ListInsightsColumn");
const { AddPlacesDialog } = await import("./AddPlacesDialog");
const { PairwiseDialog } = await import("./PairwiseDialog");

import { type ReactNode, useEffect, useState } from "react";
import type { ListFilter } from "../adapter";
import type { AddEntryCandidate } from "../add-entry";
import type { TierListItemDisplay } from "../types";

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const settle = () => new Promise((r) => setTimeout(r, 0));
const render = async (node: ReactNode) => {
  await act(async () => {
    root.render(node);
    await settle();
  });
};
const all = (selector: string) =>
  Array.from(document.querySelectorAll<HTMLElement>(selector));
const one = (selector: string): HTMLElement => {
  const element = document.querySelector<HTMLElement>(selector);
  assert.ok(element, `no ${selector}`);
  return element;
};
const byLabel = (label: string) => one(`[aria-label="${label}"]`);
const byText = (selector: string, text: string): HTMLElement => {
  const element = all(selector).find((e) => e.textContent?.trim() === text);
  assert.ok(element, `no ${selector} reading "${text}"`);
  return element;
};
const click = async (element: HTMLElement) => {
  await act(async () => {
    element.click();
    await settle();
  });
};
const key = async (target: HTMLElement, k: string) => {
  await act(async () => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }),
    );
    await settle();
  });
};

const row = (
  id: string,
  band: number,
  kind: string,
  city: string,
): TierListItemDisplay => ({
  id,
  band,
  position: 0,
  name: `Place ${id}`,
  subtitle: "",
  href: `/places/p-${id}`,
  ownerScore: null,
  viewerScore: null,
  publicRating: null,
  publicRatingCount: null,
  facets: { kind, city, state: "WI", style: null, country: null, maker: null },
  location: null,
});
const ROWS = [
  row("1", 5, "Cocktail bar", "Madison"),
  row("2", 5, "Cocktail bar", "Chicago"),
  row("3", 4, "Pub", "Madison"),
];

describe("ListSortPopover (arrange)", () => {
  test("a listbox of the four orders; arrows and Enter choose; an unavailable one is never chosen", async () => {
    const chosen: string[] = [];
    await render(
      <ListSortPopover
        value="rank"
        open
        unavailable={["near"]}
        onValueChange={(order) => chosen.push(order)}
      />,
    );
    const listbox = one('[role="listbox"][aria-label="Arrange by"]');
    // F-100: the popover's dialog is named, not an anonymous dialog.
    const dialog = listbox.closest('[role="dialog"]');
    assert.ok(dialog, "the popover is a dialog");
    assert.equal(dialog.getAttribute("aria-label"), "Order");
    const options = all('[role="option"]');
    assert.deepEqual(
      options.map((o) => [o.textContent, o.getAttribute("aria-selected")]),
      [
        ["By rank", "true"],
        ["Nearest", "false"],
        ["By city", "false"],
        ["Everyone’s rating", "false"],
      ],
    );
    assert.equal(document.activeElement, options[0]);
    await key(listbox, "ArrowDown");
    assert.equal(document.activeElement, options[1]);
    await key(listbox, "Enter");
    assert.deepEqual(chosen, [], "Nearest is unavailable");
    await key(listbox, "ArrowDown");
    await key(listbox, "Enter");
    assert.deepEqual(chosen, ["city"]);
  });

  test("the trigger names its key and the order it shows", async () => {
    await render(<ListSortPopover value="crowd" onValueChange={() => {}} />);
    const trigger = one('button[aria-haspopup="listbox"]');
    assert.equal(trigger.getAttribute("aria-keyshortcuts"), "S");
    assert.equal(trigger.textContent, "Everyone’s rating");
  });
});

describe("ListMenu (list-menu)", () => {
  test("the owner gets View on the map, Details and Delete list; Delete only asks", async () => {
    const calls: string[] = [];
    await render(
      <ListMenu
        open
        isOwner
        mapHref="/map?list=tl-1"
        onDetails={() => calls.push("details")}
        onDelete={() => calls.push("delete")}
      />,
    );
    const items = all('[role="menuitem"]');
    assert.deepEqual(
      items.map((i) => i.textContent),
      ["View on the map", "Details", "Delete list"],
    );
    assert.equal(
      byText('[role="menuitem"]', "View on the map").getAttribute("href"),
      "/map?list=tl-1",
    );
    await click(byText('[role="menuitem"]', "Delete list"));
    assert.deepEqual(calls, ["delete"]);
  });

  test("anyone else gets no Details and no Delete list", async () => {
    const calls: string[] = [];
    await render(
      <ListMenu
        open
        isOwner={false}
        mapHref="/map?list=tl-1"
        onDetails={() => calls.push("details")}
        onDelete={() => calls.push("delete")}
      />,
    );
    assert.deepEqual(
      all('[role="menuitem"]').map((i) => i.textContent),
      ["View on the map"],
    );
    await render(
      <ListMenu
        isOwner={false}
        mapHref={null}
        onDetails={() => calls.push("details")}
        onDelete={() => calls.push("delete")}
      />,
    );
    assert.equal(all('[aria-label="More for this list"]').length, 0);
    assert.deepEqual(calls, []);
  });
});

describe("ListFilterPanel units (F-175)", () => {
  test("Near me's chips follow the Units setting", async () => {
    window.localStorage.setItem("ca-units", "mi");
    try {
      await render(
        <ListFilterPanel
          items={ROWS}
          listType="place"
          filter={NO_FILTER}
          onFilterChange={() => {}}
          origin={{ latitude: 43.07, longitude: -89.4 }}
          onClose={() => {}}
        />,
      );
      const near = one('[role="group"][aria-label="Near me"]');
      const text = near.textContent ?? "";
      assert.doesNotMatch(text, /km/);
      assert.match(text, /mi\b/);
    } finally {
      window.localStorage.removeItem("ca-units");
    }
  });
});

describe("ListFilterPanel (filter)", () => {
  test("groups with counts from the rows; a chip toggles; the tally updates", async () => {
    const seen: ListFilter[] = [];
    const draw = (filter: ListFilter) =>
      render(
        <ListFilterPanel
          items={ROWS}
          listType="place"
          filter={filter}
          onFilterChange={(next) => seen.push(next)}
          onClose={() => {}}
        />,
      );
    await draw(NO_FILTER);
    assert.ok(byLabel("Filter").matches("aside"));
    assert.deepEqual(
      all('[role="group"]').map((g) => g.getAttribute("aria-label")),
      // F-266 (FR-22): Near me is drawn before a location is known.
      ["Near me", "Place type", "City", "State", "Band"],
    );
    assert.equal(one("output").textContent, "3 of 3");
    assert.equal(
      (byText("button", "Clear") as HTMLButtonElement).disabled,
      true,
    );
    const bars = byLabel("Cocktail bar, 2 entries");
    assert.equal(bars.getAttribute("aria-pressed"), "false");
    await click(bars);
    assert.deepEqual(seen.at(-1)?.picked.kind, ["Cocktail bar"]);

    await draw(seen.at(-1) ?? NO_FILTER);
    assert.equal(one("output").textContent, "2 of 3");
    assert.equal(
      byLabel("Cocktail bar, 2 entries, on").getAttribute("aria-pressed"),
      "true",
    );
    await click(byText("button", "Clear"));
    assert.deepEqual(seen.at(-1), NO_FILTER);
    assert.equal(
      byLabel("Close the filter").getAttribute("aria-keyshortcuts"),
      "X Escape",
    );
  });

  test("Escape closes the panel when it is the top layer (F-98)", async () => {
    let closes = 0;
    await render(
      <ListFilterPanel
        items={ROWS}
        listType="place"
        filter={NO_FILTER}
        onFilterChange={() => {}}
        onClose={() => {
          closes += 1;
        }}
      />,
    );
    await act(async () => {
      assert.equal(closeTopOnEscape(), true);
      await settle();
    });
    assert.equal(closes, 1);
  });

  test("no match: No places match and one action, Clear filters", async () => {
    let cleared = 0;
    await render(
      <ListFilterNoMatch
        onClearFilters={() => {
          cleared += 1;
        }}
      />,
    );
    assert.ok(container.textContent?.includes("No places match"));
    await click(byText("button", "Clear filters"));
    assert.equal(cleared, 1);
  });
});

describe("ComparePane (compare)", () => {
  const a = { item: ROWS[0] as TierListItemDisplay, rank: 2 };
  const b = { item: ROWS[2] as TierListItemDisplay, rank: 3 };

  test("a section named for the two, a row per fact, Open page for each", async () => {
    await render(
      <ComparePane a={a} b={b} listType="place" onClose={() => {}} />,
    );
    const pane = byLabel("Compare 2 places");
    assert.equal(pane.tagName, "SECTION");
    // F-103 / FR-8: the pane's slim head, no photo, its Close outlined (3:1).
    const head = one('[data-slot="pane-head"]');
    assert.ok(pane.contains(head));
    assert.equal(head.textContent?.startsWith("Compare"), true);
    assert.match(byLabel("Close compare").className, /border/);
    assert.deepEqual(
      all('th[scope="row"]').map((th) => th.textContent),
      ["Band", "Kind", "Where", "Rating", "Crowd"],
    );
    assert.ok(!container.textContent?.includes("None"), "– not None (F-104)");
    assert.equal(
      all("button").some((x) => x.textContent === "Swap them"),
      false,
    );
    assert.equal(byLabel("Open Place 1").getAttribute("href"), "/places/p-1");
  });

  test("Swap them only when offered; Esc closes", async () => {
    let swaps = 0;
    let closes = 0;
    await render(
      <ComparePane
        a={a}
        b={b}
        listType="place"
        onSwap={() => {
          swaps += 1;
        }}
        onClose={() => {
          closes += 1;
        }}
      />,
    );
    await click(byText("button", "Swap them"));
    assert.equal(swaps, 1);
    // The shell's Escape (handleAppKey) closes the top layer: the pane is it.
    await act(async () => {
      assert.equal(closeTopOnEscape(), true);
      await settle();
    });
    assert.equal(closes, 1);
  });
});

describe("PairwiseDialog (add-pair)", () => {
  test("the band step takes focus when it arrives, not Close (F-102)", async () => {
    await render(
      <PairwiseDialog
        open
        onClose={() => {}}
        tierListId="tl-1"
        candidates={[
          {
            id: "p1",
            entityType: "place",
            name: "Place p1",
            subtitle: "",
            myScore: null,
          },
        ]}
      />,
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    const first = all('[role="radio"]')[0];
    assert.ok(first, "the band step drew");
    assert.equal(document.activeElement, first);
  });
});

describe("Add a place, then the band step (F-222)", () => {
  /** The page's wiring: Add a place opens the picker; its add opens pairs. */
  function Flow() {
    const [addOpen, setAddOpen] = useState(false);
    const [pairs, setPairs] = useState<AddEntryCandidate[]>([]);
    return (
      <>
        <button type="button" onClick={() => setAddOpen(true)}>
          Add a place
        </button>
        <AddPlacesDialog
          open={addOpen}
          onClose={() => setAddOpen(false)}
          sections={[
            {
              title: "Near you · not on this list",
              candidates: [
                {
                  id: "p1",
                  entityType: "place",
                  name: "Place p1",
                  subtitle: "",
                  myScore: null,
                },
              ],
            },
          ]}
          onList={new Set()}
          query=""
          onQueryChange={() => {}}
          results={null}
          onConfirm={(chosen) => {
            setAddOpen(false);
            setPairs(chosen);
          }}
        />
        <PairwiseDialog
          open={pairs.length > 0}
          onClose={() => setPairs([])}
          tierListId="tl-1"
          candidates={pairs}
        />
      </>
    );
  }

  test("Escape from the band step returns focus to Add a place, not the page", async () => {
    await render(<Flow />);
    const opener = byText("button", "Add a place");
    await act(async () => opener.focus());
    await click(opener);
    await click(all('[role="option"]')[0] as HTMLElement);
    await click(byText("button", "Add 1 place"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    const band = all('[role="radio"]')[0];
    assert.ok(band, "the band step drew");
    assert.equal(document.activeElement, band);
    await key(band, "Escape");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    assert.equal(all('[role="radio"]').length, 0, "the band step closed");
    assert.equal(document.activeElement, opener);
  });
});

describe("ListInsightsColumn (ranked)", () => {
  test("while the list loads, the column holds with a named skeleton", async () => {
    await render(<ListInsightsColumn panel={null} onHide={() => {}} />);
    assert.ok(byLabel("Insights").matches("aside"));
    assert.ok(byLabel("Loading insights"));
    assert.equal(all("button").length, 0, "no Hide before it loads");
  });
});

describe("AddPlacesDialog (add-place)", () => {
  const place = (id: string): AddEntryCandidate => ({
    id,
    entityType: "place",
    name: `Place ${id}`,
    subtitle: "Pub · Madison",
    myScore: null,
  });

  const draw = (confirmed: AddEntryCandidate[][], onList: Set<string>) =>
    render(
      <AddPlacesDialog
        open
        onClose={() => {}}
        sections={[
          {
            title: "Near you · not on this list",
            candidates: [place("p1"), place("p2"), place("p3")],
          },
        ]}
        onList={onList}
        query=""
        onQueryChange={() => {}}
        results={null}
        onConfirm={(picks) => confirmed.push(picks)}
      />,
    );

  test("an entry on the list is never offered, and nothing is added unpicked", async () => {
    const confirmed: AddEntryCandidate[][] = [];
    await draw(confirmed, new Set(["/places/p2"]));
    const dialog = one('[role="dialog"]');
    // F-101: a fixed-height dialog's grid gives the spare height to the
    // body, so the search sits under the title, not mid-dialog.
    assert.ok(
      dialog.className.includes("md:grid-rows-[auto_minmax(0,1fr)_auto]"),
      dialog.className,
    );
    const listbox = one('[role="listbox"]');
    assert.equal(listbox.getAttribute("aria-multiselectable"), "true");
    assert.deepEqual(
      all('[role="option"]').map((o) => o.textContent?.startsWith("Place p")),
      [true, true],
    );
    assert.equal(
      all('[role="option"]').some((o) => o.textContent?.includes("Place p2")),
      false,
    );
    const add = byText("button", "Pick places to add") as HTMLButtonElement;
    assert.equal(add.disabled, true);
    await click(add);
    assert.deepEqual(confirmed, []);
  });

  test("picks by click and by Space, in pick order; Add 2 places sends them", async () => {
    const confirmed: AddEntryCandidate[][] = [];
    await draw(confirmed, new Set());
    const options = all('[role="option"]');
    const [first, , third] = options;
    assert.ok(first && third);
    await click(third);
    assert.equal(third.getAttribute("aria-selected"), "true");
    await act(async () => first.focus());
    await key(first, " ");
    assert.equal(first.getAttribute("aria-selected"), "true");
    assert.equal(one("output").textContent, "2 picked");
    await click(byText("button", "Add 2 places"));
    assert.deepEqual(
      confirmed.map((picks) => picks.map((p) => p.id)),
      [["p3", "p1"]],
    );
  });

  test("F-268: the rows scroll in their own region, never under the footer", async () => {
    await draw([], new Set());
    const rows = one('[data-slot="add-places-rows"]');
    assert.match(rows.className, /\boverflow-y-auto\b/);
    assert.match(rows.className, /\bmin-h-0\b/);
    assert.ok(rows.contains(one('[role="listbox"]')), "the rows are in it");
    assert.equal(
      rows.contains(one('input[aria-label="Search places"]')),
      false,
      "the search stays put above them",
    );
    // The body fills its grid row and clips, so the footer row is its own.
    const column = rows.parentElement;
    assert.ok(column);
    assert.match(column.className, /\bh-full\b/);
    const footer = byText("button", "Cancel").closest(
      '[data-slot="dialog-footer"]',
    );
    assert.ok(footer, "the footer is the dialog's own row");
    assert.equal(rows.contains(footer), false);
  });

  test("Cancel adds nothing", async () => {
    const confirmed: AddEntryCandidate[][] = [];
    await draw(confirmed, new Set());
    await click(all('[role="option"]')[0] as HTMLElement);
    await click(byText("button", "Cancel"));
    assert.deepEqual(confirmed, []);
  });
});
