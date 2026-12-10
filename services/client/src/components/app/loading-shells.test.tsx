/**
 * X24's loading shells, server-rendered as `loading.tsx` renders them: the
 * shell contract (`LoadingShell` / `ShellBlocks`), then each route's shell —
 * shaped like its page, its chrome real, its placeholders delayed, and no
 * spinner anywhere. Plus `TogglePop`'s first paint (no pop on mount).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, prefetch: () => {} }),
  usePathname: () => "/cellars",
  useSearchParams: () => new URLSearchParams(),
}));

const { LoadingShell, ShellBlocks } = await import("./LoadingShell");
const { TogglePop } = await import("./TogglePop");
const { CellarsShell } = await import("@/components/cellar/CellarsShell");
const { CellarHomeShell } = await import("@/components/cellar/CellarHomeShell");
const { MapShell } = await import("@/components/map/core/MapShell");
const { PlaceDetailsShell } = await import(
  "@/components/map/places/PlaceDetailsShell"
);
const { SearchLandingShell } = await import(
  "@/components/search/SearchLandingShell"
);
const { MeHubShell } = await import("@/components/user/MeHub");
const { CaptureShell } = await import("@/components/capture/CaptureShell");

const html = (node: ReactNode) => renderToStaticMarkup(node);
const SPINNER = /animate-spin|data-slot="spinner"/;

describe("LoadingShell / ShellBlocks", () => {
  test("a busy region with one status line; placeholders are decoration", () => {
    const out = html(
      <LoadingShell label="cellars">
        <p>Cellars</p>
        <ShellBlocks>
          <div>block</div>
        </ShellBlocks>
      </LoadingShell>,
    );
    assert.match(out, /^<div data-loading-shell="" aria-busy="true"/);
    assert.match(out, /<p role="status" class="sr-only">Loading cellars…<\/p>/);
    assert.match(out, /<p>Cellars<\/p>/, "chrome renders as itself");
    assert.match(
      out,
      /<div aria-hidden="true" data-slot="shell-blocks" class="skeleton-reveal">/,
    );
  });

  test("the reveal waits --ca-skeleton-delay (120 ms), then fades", () => {
    const css = readFileSync(
      fileURLToPath(new URL("../../app/globals.css", import.meta.url)),
      "utf8",
    );
    assert.match(css, /--ca-skeleton-delay:\s*120ms;/);
    assert.match(
      css,
      /@utility skeleton-reveal \{\s*animation: ca-fade-in var\(--ca-dur-short\) var\(--ca-ease-enter\)\s+var\(--ca-skeleton-delay\) both;/,
    );
  });
});

describe("the route shells", () => {
  test("every shell is a LoadingShell, with no spinner", () => {
    for (const [name, node] of [
      ["cellars", <CellarsShell key="c" />],
      ["cellar home", <CellarHomeShell key="ch" />],
      ["map", <MapShell key="m" />],
      ["me", <MeHubShell key="me" />],
      ["home", <SearchLandingShell key="s" />],
      ["place", <PlaceDetailsShell key="p" />],
      ["capture", <CaptureShell key="a" />],
    ] as const) {
      const out = html(node);
      assert.match(out, /data-loading-shell=""/, `${name} is a shell`);
      assert.doesNotMatch(out, SPINNER, `${name} shows no spinner`);
      assert.match(out, /data-slot="skeleton"/, `${name} has placeholders`);
    }
  });

  test("To finish (Add-desktop to-finish-loading): the rows' shell, and the pane's skeleton from md up", async () => {
    const { default: ToFinishLoading } = await import(
      "@/app/(authenticated)/to-finish/loading"
    );
    const out = html(<ToFinishLoading />);
    assert.match(out, /data-loading-shell=""/);
    assert.doesNotMatch(out, SPINNER);
    assert.match(
      out,
      /data-slot="to-finish-pane-skeleton"[^>]*class="[^"]*hidden[^"]*md:flex/,
    );
  });

  test("Capture (X06): a live Close over the camera and mode-row frames", () => {
    const out = html(<CaptureShell />);
    assert.match(out, /<button[^>]*aria-label="Close"/);
    assert.match(out, /aspect-\[3\/4\]/);
    assert.match(out, /Loading the camera…/);
  });

  test("Cellars: the bar's title, a live New cellar link, Drink soon's band, then the cards (A29)", () => {
    const out = html(<CellarsShell />);
    assert.match(out, /t-large[^"]*"[^>]*>Cellars</);
    // index-loading's status and, if it stalls, index-error's words.
    assert.match(out, /Loading your cellars…/);
    assert.match(out, /<a[^>]*href="\/cellars\/add"[^>]*>.*New cellar/);
    // A29: Drink soon's three rows stand in above the card skeletons.
    const soon = out.indexOf('data-slot="drink-soon-skeleton"');
    assert.ok(soon > 0);
    assert.equal(out.match(/min-h-16 items-center/g)?.length, 3);
    const cards = out.match(/grid h-\[184px\] grid-cols-4/g)?.length;
    // Two on a phone; from md the board's eight (Cellars-desktop
    // `index-loading`), four to a row.
    assert.equal(cards, 8);
    assert.equal(out.match(/hidden md:flex/g)?.length, 6);
    assert.match(out, /lg:grid-cols-4/);
    assert.ok(soon < out.indexOf("h-[184px]"));
    // No outline on a card skeleton: containers lose theirs.
    assert.doesNotMatch(out, /rounded-lg border/);
    // The page's Cellars · Recipes segment, so the page lands where the
    // shell drew it.
    assert.match(out, /data-slot="cellar-segments"/);
    assert.match(out, /<a[^>]*href="\/recipes"[^>]*>Recipes</);
  });

  test("Cellar shelf (Cellar-flow loading): head, toolbar, strip, then 173 by 300 tiles", () => {
    const out = html(<CellarHomeShell />);
    assert.match(out, /Loading cellar…/);
    assert.match(out, /data-slot="cellar-shell-head"/);
    assert.match(out, /data-slot="cellar-shell-toolbar"/);
    assert.match(out, /data-slot="cellar-shell-strip"/);
    // Four on a phone; the desktop's rows of tiles (Cellars-desktop
    // `shelf-loading`) add eight more from `md`.
    assert.equal(out.match(/aspect-\[173\/300\]/g)?.length, 12);
    assert.equal(
      out.match(/hidden aspect-\[173\/300\][^"]*md:block/g)?.length,
      8,
    );
  });

  test("Map: the canvas surface and the search pill, no full-screen message", () => {
    const out = html(<MapShell />);
    assert.match(out, /data-slot="map-shell"/);
    assert.match(out, /bg-surface-1/);
    assert.match(out, />Search places</);
    assert.doesNotMatch(out, /Loading map/);
    const waiting = html(<MapShell status="Getting your location..." />);
    assert.match(waiting, />Getting your location\.\.\.</);
    // The location wait is what the status line says (it used to be the
    // pill's own role="status"), and the pill is not read a second time.
    assert.match(
      waiting,
      /<p role="status" class="sr-only">Getting your location\.\.\.<\/p>/,
    );
    assert.doesNotMatch(waiting, /Loading the map/);
    assert.match(waiting, /<p aria-hidden="true"[^>]*>Getting your location/);
  });

  test("Me: the hub's fixed rows are real links; the header is a placeholder", () => {
    const out = html(<MeHubShell />);
    for (const href of [
      "/friends",
      "/taste-profile",
      "/recap",
      "/me/stamps",
      "/me/settings",
      "/users/edit",
    ]) {
      assert.match(out, new RegExp(`href="${href}"`), href);
    }
    assert.doesNotMatch(out, /<h1/, "no name until the viewer is known");
  });

  test("Home: the search box drawn, not live (the real one takes focus)", () => {
    const out = html(<SearchLandingShell />);
    assert.match(out, />Search</);
    assert.doesNotMatch(out, /<input/);
  });

  test("Search on desktop: the drawn box is the phone's; the header holds the field (J-41)", () => {
    const out = html(<SearchLandingShell />);
    assert.match(out, /data-search-shell-field="" class="[^"]*md:hidden/);
  });

  test("Place: placeholders, then the server-read hero outside the wait", () => {
    const bare = html(<PlaceDetailsShell />);
    assert.doesNotMatch(bare, /<h1/);
    assert.match(bare, /Loading the place…/);

    const hero = html(
      <PlaceDetailsShell hero={{ name: "Cork & Barrel", category: "bar" }} />,
    );
    assert.match(hero, /<h1 class="t-title[^"]*">Cork &amp; Barrel<\/h1>/);
    assert.match(hero, /Loading Cork &amp; Barrel…/);
    // The hero is not behind the reveal delay: it is chrome, drawn before
    // the first (aria-hidden, delayed) block.
    assert.ok(
      hero.indexOf("<h1") < hero.indexOf('data-slot="shell-blocks"'),
      "the name is outside ShellBlocks",
    );
  });
});

describe("TogglePop", () => {
  test("first paint: no pop, at rest, the state on the wrapper", () => {
    const on = html(
      <TogglePop on>
        <svg />
      </TogglePop>,
    );
    assert.match(on, /data-slot="toggle-pop"/);
    assert.match(on, /data-state="on"/);
    assert.doesNotMatch(on, /scale\(1\.18\)/);
  });
});
