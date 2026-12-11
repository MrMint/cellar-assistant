/**
 * The shared route shells (perf audit finding 1): each is a `LoadingShell`
 * with its page's bar and no spinner, and every signed-in page that renders
 * something has a `loading.tsx` at or above it, so a tap always swaps to a
 * shell at once instead of freezing on the old page.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ItemPageShell } from "@/components/item/ItemPageShell";
import {
  BrandShell,
  FormPageShell,
  ListPageShell,
  RecapShell,
  TierListShell,
  TierListsShell,
} from "./RouteShells";

const html = (node: ReactNode) => renderToStaticMarkup(node);
const SPINNER = /animate-spin|data-slot="spinner"/;

describe("the shared route shells", () => {
  const shells = [
    ["item", <ItemPageShell key="i" />],
    ["form", <FormPageShell key="f" label="the form" title="New list" />],
    ["list", <ListPageShell key="l" label="friends" title="Friends" />],
    ["tiles", <ListPageShell key="t" label="loved" body="tiles" />],
    ["tier lists", <TierListsShell key="tl" />],
    ["tier list", <TierListShell key="t1" />],
    ["brand", <BrandShell key="b" />],
    ["recap", <RecapShell key="r" />],
  ] as const;

  test("each is a LoadingShell with delayed blocks and no spinner", () => {
    for (const [name, node] of shells) {
      const out = html(node);
      assert.match(out, /data-loading-shell=""/, name);
      assert.match(out, /aria-busy="true"/, name);
      assert.match(out, /data-slot="shell-blocks"/, name);
      assert.doesNotMatch(out, SPINNER, name);
    }
  });

  test("a static title is real text; a title from data is a block", () => {
    const known = html(<ListPageShell label="friends" title="Friends" />);
    assert.match(known, /<p class="t-title[^"]*">Friends<\/p>/);
    const unknown = html(<FormPageShell label="the list" />);
    assert.doesNotMatch(unknown, /t-title/);
  });

  test("the item shell has Back and More discs and the plate beside the name (CEL-67)", () => {
    const out = html(<ItemPageShell />);
    assert.match(out, /rounded-disc/);
    assert.match(out, /h-24 w-\[72px\]/);
    assert.doesNotMatch(out, /h-\[300px\]/);
    assert.match(out, /Loading the drink…/);
  });
});

describe("the Lists shells (STATES-6, Tier-list loading)", () => {
  test("the Lists index draws its three pinned pages, named, before Yours", () => {
    const out = html(<TierListsShell />);
    assert.match(out, /data-slot="shell-pins"/);
    const at = (text: string) => out.indexOf(text);
    for (const pin of ["Top rated", "Favorites", "Want to try"]) {
      assert.ok(at(pin) > 0, pin);
      assert.ok(at(pin) < at(">Yours<"), `${pin} sits above Yours`);
    }
    assert.match(out, /Loading your lists…/);
  });

  test("a list page shows its tabs and tools dimmed, rows beside a rail, and no dock", () => {
    const out = html(<TierListShell />);
    assert.match(out, /data-slot="shell-list-tabs"[^>]*text-ink-3/);
    // F-85 (W3-14): the words the real tabs read (TierListViewPage).
    assert.ok(out.includes(">Ranked<") && out.includes(">Insights<"));
    assert.doesNotMatch(out, />Rankings</);
    assert.match(out, /data-slot="shell-rail"/);
    assert.doesNotMatch(out, /Add a place|Near me/);
  });
});

describe("loading boundaries", () => {
  const app = fileURLToPath(
    new URL("../../app/(authenticated)", import.meta.url),
  );

  /**
   * Pages that only redirect, the dev-only kit, and the proxy's prerendered
   * 404 page (`lib/share/proxy-status.ts`): no shell is drawn.
   */
  const NO_SHELL = new Set([
    "add/unavailable",
    "brands",
    "cellars/[cellarId]",
    "discoveries",
    "kit",
    "map/scans",
    "recipes/ai-generator",
    "top-rated",
    "users",
  ]);

  function pageDirs(dir: string): string[] {
    const out: string[] = [];
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) out.push(...pageDirs(path));
      else if (name === "page.tsx") out.push(dir);
    }
    return out;
  }

  const covered = (dir: string): boolean => {
    for (let d = dir; d.startsWith(app) && d !== app; d = dirname(d)) {
      if (existsSync(join(d, "loading.tsx"))) return true;
    }
    return false;
  };

  /** Route groups like `(home)` are not URL segments. */
  const route = (dir: string) =>
    relative(app, dir)
      .split("/")
      .filter((part) => !/^\(.*\)$/.test(part))
      .join("/");

  test("every signed-in page that renders has a loading.tsx at or above it", () => {
    const missing = pageDirs(app)
      .filter((dir) => !NO_SHELL.has(route(dir)))
      .filter((dir) => !covered(dir))
      .map(route);
    assert.deepEqual(missing, []);
  });

  test("an edit page has its own form shell, not its item's", () => {
    for (const type of [
      "wines",
      "beers",
      "spirits",
      "coffees",
      "sakes",
      "teas",
    ]) {
      assert.ok(
        existsSync(join(app, type, "[itemId]", "edit", "loading.tsx")),
        type,
      );
      assert.ok(
        existsSync(
          join(
            app,
            "cellars",
            "[cellarId]",
            type,
            "[itemId]",
            "edit",
            "loading.tsx",
          ),
        ),
        type,
      );
    }
  });
});
