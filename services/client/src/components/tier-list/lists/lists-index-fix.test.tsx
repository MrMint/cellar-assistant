/**
 * 5C fix round (lindex): the Lists index walks its cards with J / K like
 * the Cellars index (F-107, W-b-8); the kind chips can be radios in a
 * radiogroup, as SegmentedControl's segments are (F-106, H5C-lindex-4);
 * and the copy follows the board (F-108, FR-3).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";

GlobalRegistrator.register({ url: "http://localhost/tier-lists" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/tier-lists",
  useSearchParams: () => new URLSearchParams(),
}));

const { LISTS_INDEX_KEYS, stepListCard } = await import("../TierListsPage");
const { FilterChip, FilterChipRadioGroup } = await import(
  "@/components/app/FilterChip"
);
const { LIST_KINDS } = await import("./model");
const { SECTION_TITLES } = await import(
  "@/components/common/CollectionSection"
);

const cards = (count: number) => {
  document.body.innerHTML = Array.from(
    { length: count },
    (_, index) =>
      `<article data-slot="list-card"><h3><a id="c${index}" href="/tier-lists/${index}">List ${index}</a></h3></article>`,
  ).join("");
  return Array.from(document.querySelectorAll<HTMLElement>("a"));
};

describe("F-107: J / K walk the list cards (W-b-8)", () => {
  test("the keys dialog names J K and Enter, beside C and /", () => {
    assert.deepEqual(
      LISTS_INDEX_KEYS.rows.map((row) => row.keys),
      ["J K", "Enter", "C", "/"],
    );
  });

  test("J takes the first card, then the next; K steps back", () => {
    const links = cards(3);
    assert.equal(stepListCard(1, false), true);
    assert.equal(document.activeElement, links[0]);
    stepListCard(1, false);
    assert.equal(document.activeElement, links[1]);
    stepListCard(-1, false);
    assert.equal(document.activeElement, links[0]);
  });

  test("K with nothing focused takes the last; the walk stops at the ends", () => {
    const links = cards(2);
    (document.activeElement as HTMLElement | null)?.blur();
    stepListCard(-1, false);
    assert.equal(document.activeElement, links[1]);
    stepListCard(1, false);
    assert.equal(document.activeElement, links[1]);
  });

  test("an arrow with no card focused is left to the page", () => {
    cards(2);
    (document.activeElement as HTMLElement | null)?.blur();
    assert.equal(stepListCard(1, true), false);
  });
});

const mount = async (node: ReactNode) => {
  document.body.innerHTML = "";
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(node));
  return { host, unmount: () => act(async () => root.unmount()) };
};

describe("F-106: kind chips as radios (H5C-lindex-4)", () => {
  test("a radio chip carries aria-checked, not aria-pressed", () => {
    const on = renderToStaticMarkup(
      <FilterChip role="radio" selected>
        Wines
      </FilterChip>,
    );
    assert.match(on, /role="radio"/);
    assert.match(on, /aria-checked="true"/);
    assert.doesNotMatch(on, /aria-pressed/);
    assert.match(on, /tabindex="0"/);
    const off = renderToStaticMarkup(
      <FilterChip role="radio" selected={false}>
        Beers
      </FilterChip>,
    );
    assert.match(off, /aria-checked="false"/);
    assert.match(off, /tabindex="-1"/, "one tab stop: the checked radio");
  });

  test("a toggle chip keeps aria-pressed", () => {
    const html = renderToStaticMarkup(
      <FilterChip selected={false}>Open</FilterChip>,
    );
    assert.match(html, /aria-pressed="false"/);
    assert.doesNotMatch(html, /role="radio"|aria-checked/);
  });

  test("the group is a named radiogroup; arrows move focus, never the choice", async () => {
    const picked: string[] = [];
    const { host, unmount } = await mount(
      <FilterChipRadioGroup aria-label="Kind">
        {["Places", "Beers", "Wines"].map((label, index) => (
          <FilterChip
            key={label}
            role="radio"
            selected={index === 0}
            disabled={label === "Beers" ? false : undefined}
            onClick={() => picked.push(label)}
          >
            {label}
          </FilterChip>
        ))}
      </FilterChipRadioGroup>,
    );
    const group = host.querySelector('[role="radiogroup"]');
    assert.ok(group);
    assert.equal(group.getAttribute("aria-label"), "Kind");
    const radios = Array.from(
      host.querySelectorAll<HTMLElement>('[role="radio"]'),
    );
    radios[0]?.focus();
    const press = async (key: string) =>
      act(async () => {
        document.activeElement?.dispatchEvent(
          new KeyboardEvent("keydown", { key, bubbles: true }),
        );
      });
    await press("ArrowRight");
    assert.equal(document.activeElement, radios[1]);
    await press("ArrowDown");
    assert.equal(document.activeElement, radios[2]);
    await press("ArrowRight");
    assert.equal(document.activeElement, radios[0], "wraps");
    await press("ArrowLeft");
    assert.equal(document.activeElement, radios[2]);
    await press("Home");
    assert.equal(document.activeElement, radios[0]);
    await press("End");
    assert.equal(document.activeElement, radios[2]);
    assert.deepEqual(picked, [], "no surprise action");
    await unmount();
  });
});

describe("F-108: copy follows the board (FR-3)", () => {
  test("the kind chip reads Sake, not Sakes", () => {
    const labels = LIST_KINDS.map((kind) => kind.label);
    assert.ok(labels.includes("Sake"));
    assert.ok(!labels.includes("Sakes"));
  });

  test("Yours' heading is Yours (both boards); its region is Your lists", async () => {
    // The phone board heads the section "Yours" and names the region
    // "Your lists" (Social-Lists `lsec`); the page's region name is pinned
    // in lists-desktop.test.tsx and e2e 07.
    assert.equal(SECTION_TITLES.MINE, "Yours");
  });
});
