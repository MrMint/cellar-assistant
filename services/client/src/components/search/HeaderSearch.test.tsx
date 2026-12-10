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
    assert.deepEqual(pushes, ["/search?in=lists"]);
  });

  test("leaving the screen puts back All and the default words", async () => {
    await act(async () => root.render(<Shell lists />));
    await act(async () => root.render(<Shell lists={false} />));
    assert.equal(field()?.placeholder, HEADER_SEARCH_LABEL);
    await act(async () => field()?.focus());
    const lit = host.querySelector(
      '[data-slot="header-search-popover"] fieldset [aria-pressed="true"]',
    );
    assert.equal(lit?.textContent, "All");
  });
});
