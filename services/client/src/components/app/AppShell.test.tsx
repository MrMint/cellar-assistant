/**
 * Where the phone's tab bar shows (F-170, FR-2 / H-65): the Search boards
 * draw the tab bar on /search, so the shell keeps it there. It still steps
 * aside for capture and the full-screen routes.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import * as desktopHeader from "@/components/shell/DesktopHeader";
import { HEADER_SEARCH_SCOPES } from "@/components/shell/DesktopHeader";
import {
  addModeOf,
  contentLayout,
  hasDesktopHeader,
  isAddIndexRoute,
} from "./AppShell";

describe("L22: a cold /add at desktop width is the Add dialog", () => {
  test("only /add itself, not its children", () => {
    assert.equal(isAddIndexRoute("/add"), true);
    assert.equal(isAddIndexRoute("/add/"), true);
    assert.equal(isAddIndexRoute("/add/import"), false);
    assert.equal(isAddIndexRoute("/add/wine"), false);
    assert.equal(isAddIndexRoute("/cellars/a/items/add"), false);
  });
  test("?mode= carries Type it and Import, nothing else", () => {
    assert.equal(addModeOf("type"), "type");
    assert.equal(addModeOf("import"), "import");
    assert.equal(addModeOf("menu"), undefined);
    assert.equal(addModeOf(null), undefined);
  });
});

describe("the tab bar", () => {
  test("shows on /search (the board wins)", () => {
    assert.equal(contentLayout("/search").tabBar, true);
    assert.equal(contentLayout("/").tabBar, true);
  });
  test("steps aside for capture and full-screen routes", () => {
    assert.equal(contentLayout("/add").tabBar, false);
    assert.equal(contentLayout("/recap").tabBar, false);
    assert.equal(contentLayout("/recipes/r1/make").tabBar, false);
  });
});

describe("the phone gutter on the map's pages (F-9, WALK-A-4)", () => {
  test("a scan's page gets the shell's gutter", () => {
    assert.equal(contentLayout("/map/scans/s1").padded, true);
  });
  test("the canvas and create-place (which pads itself) stay edge to edge", () => {
    assert.equal(contentLayout("/map").padded, false);
    assert.equal(contentLayout("/map/create-place").padded, false);
  });
});

describe("the desktop header (DSA-5, DSB-1)", () => {
  test("sits over every routed page, search and the map's pages included", () => {
    for (const path of [
      "/",
      "/cellars",
      "/tier-lists",
      "/map/scans",
      "/search",
      "/me",
    ]) {
      assert.equal(hasDesktopHeader(path), true, path);
    }
  });
  test("steps aside for capture and full-screen routes", () => {
    for (const path of ["/add", "/recipes/r1/make"]) {
      assert.equal(hasDesktopHeader(path), false, path);
    }
  });
  test("DESK-29: stays over the recap, which fills only a phone's screen", () => {
    assert.equal(hasDesktopHeader("/recap"), true);
    assert.equal(contentLayout("/recap").tabBar, false);
  });
  test("is not over the map canvas, whose search is its panel's (H5C-mapa-4)", () => {
    // Map-desktop.design.md: "Map has no 76 header across the content".
    assert.equal(hasDesktopHeader("/map"), false);
  });
  test("its scopes are A96's kinds in order, All first (F-28, L4)", () => {
    assert.deepEqual(
      HEADER_SEARCH_SCOPES.map((s) => s.scope),
      [null, "items", "places", "lists", "recipes", "brands", "cellars"],
    );
    assert.deepEqual(
      HEADER_SEARCH_SCOPES.map((s) => s.label),
      ["All", "Items", "Places", "Lists", "Recipes", "Makers", "Cellars"],
    );
  });
  test("the header keeps no query-string recents (F-149, C-core-9)", () => {
    // Recents live in search/search-recents.ts (entries, per viewer); the
    // header's deprecated string list is gone.
    assert.equal("withRecent" in desktopHeader, false);
  });
});

describe("FRESH-41: one app bar holds the transition name", () => {
  before(() => GlobalRegistrator.register());
  after(() => GlobalRegistrator.unregister());

  // The rules as written, applied in order to a scrolled list's two bars
  // (TierListViewPage). A name held twice aborts the whole transition.
  const css = readFileSync(
    new URL("../../app/view-transitions.css", import.meta.url),
    "utf8",
  );
  const rules = [
    ...css.matchAll(
      /^([^\n{}]*app-bar"\]) \{\s*view-transition-name: ([^;]+);/gm,
    ),
  ];
  const named = (html: string): (string | null)[] => {
    document.body.innerHTML = html;
    return [...document.querySelectorAll('[data-slot="app-bar"]')].flatMap(
      (bar) => {
        const last = rules.findLast(([, selector]) =>
          [...document.querySelectorAll(selector ?? "")].includes(bar),
        );
        return last?.[2] === "ca-app-bar" ? [bar.getAttribute("id")] : [];
      },
    );
  };
  const page = (compact: string) =>
    `<div><div class="sticky">${compact}</div><header id="own" data-slot="app-bar"></header></div>`;

  test("the page's own bar, until the compact one is on screen", () => {
    assert.equal(rules.length, 2);
    assert.deepEqual(named(page("")), ["own"]);
    assert.deepEqual(
      named(
        page(
          '<div data-slot="list-compact-bar"><header id="compact" data-slot="app-bar"></header></div>',
        ),
      ),
      ["compact"],
    );
  });
});

describe("S8: a screen's own bar in the tab bar's place", () => {
  test("a data-tabbar-away marker hides the shell's tab bar", () => {
    const source = readFileSync(
      new URL("./AppShell.tsx", import.meta.url),
      "utf8",
    );
    assert.match(
      source,
      /data-shell-tabbar=""\s+className="contents group-has-\[\[data-tabbar-away\]\S*\/shell:hidden"/,
    );
    assert.match(source, /group\/shell/);
  });
});

describe("R-503: a page kept hidden rules nothing in the shell", () => {
  before(() => {
    GlobalRegistrator.register();
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
  });
  after(() => GlobalRegistrator.unregister());

  const source = readFileSync(
    new URL("./AppShell.tsx", import.meta.url),
    "utf8",
  );
  for (const marker of ["data-offline-slot", "data-tabbar-away"]) {
    test(`${marker} counts only on the page shown`, async () => {
      const [, hidden] =
        new RegExp(
          `group-has-\\[\\[${marker}\\]:not\\((\\S+)\\)\\]/shell:hidden`,
        ).exec(source) ?? [];
      assert.ok(hidden, "the rule reads a kept page's marker too");
      // happy-dom has no `:not()` over a descendant, so it is asked in parts.
      const parts = hidden.replaceAll("_", " ").split(",");
      const counted = () =>
        [...host.querySelectorAll(`[${marker}]`)].filter(
          (each) => !parts.some((part) => each.matches(part)),
        ).length;
      const { Activity, act } = await import("react");
      const { createRoot } = await import("react-dom/client");
      const host = document.createElement("div");
      const root = createRoot(host);
      const visit = (shown: boolean) =>
        act(async () =>
          root.render(
            <Activity mode={shown ? "visible" : "hidden"}>
              <div {...{ [marker]: "" }} />
              <section>
                <i {...{ [marker]: "" }} />
              </section>
            </Activity>,
          ),
        );
      await visit(true);
      assert.equal(counted(), 2);
      await visit(false);
      assert.equal(host.querySelectorAll(`[${marker}]`).length, 2, "kept");
      assert.equal(counted(), 0);
      await visit(true);
      assert.equal(counted(), 2);
      await act(async () => root.unmount());
    });
  }
});
