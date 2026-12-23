import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

// The header's part, stubbed to show the search it was handed.
mock.module("@/components/shell/DesktopHeader", () => ({
  DesktopHeaderContent: (props: {
    search?: { scope?: string; placeholder?: string };
  }) => (
    <span
      data-slot="header-content"
      data-scope={props.search?.scope ?? "none"}
      data-placeholder={props.search?.placeholder ?? "none"}
    />
  ),
}));

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, prefetch: () => {} }),
  usePathname: () => "/cellars/all",
  useSearchParams: () => new URLSearchParams(),
}));

const { CellarHomeShell } = await import("./CellarHomeShell");

describe("CellarHomeShell (F-261)", () => {
  test("a desk's toolbar skeleton draws no search: the header holds the shelf's one field", () => {
    const html = renderToStaticMarkup(<CellarHomeShell />);
    const toolbar = html.match(
      /data-slot="cellar-shell-toolbar"[^>]*>(.*?)<\/div><div data-slot="cellar-shell-strip"/,
    )?.[1];
    assert.ok(toolbar, "the toolbar skeleton renders");
    const blocks = [...toolbar.matchAll(/class="([^"]*)"/g)].map((m) => m[1]);
    // Phone: search, Arrange, view. Desk: Select, Arrange, view; no search.
    const searchBlock = blocks.find((c) => c?.includes("flex-1"));
    assert.ok(searchBlock);
    assert.match(searchBlock, /\bmd:hidden\b/);
  });

  test("while it loads, the header's field is already the shelf's: Cellars scope, this cellar", () => {
    const html = renderToStaticMarkup(<CellarHomeShell />);
    assert.match(
      html,
      /data-slot="header-content" data-scope="cellars" data-placeholder="Search this cellar"/,
    );
  });

  test("All bottles says its own name while it loads, and Open and the kinds wait blank", () => {
    const html = renderToStaticMarkup(<CellarHomeShell all />);
    assert.match(html, /<h1[^>]*>All bottles<\/h1>/);
    assert.match(html, /data-placeholder="Search all bottles"/);
    const strip = html.match(
      /data-slot="cellar-shell-strip"[^>]*>(.*?)<\/div>/,
    )?.[1];
    assert.ok(strip);
    assert.doesNotMatch(strip, />[^<]+</);
    assert.match(strip, /w-26/);
  });
});
