/**
 * F-34 (WALK-A-16): the header's title is the page's h1 unless the page
 * draws its own (`heading={false}`), when it is plain text.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof document === "undefined")
  GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("@/components/search/HeaderSearch", () => ({
  HEADER_SEARCH_LABEL: "Search items, places, lists",
  HEADER_SEARCH_SCOPES: [],
  HeaderSearch: () => <input type="search" />,
  HeaderSearchFrame: () => null,
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { DesktopHeader, DesktopHeaderContent, DesktopHeaderProvider } =
  await import("./DesktopHeader");

let root: ReturnType<typeof createRoot> | null = null;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

async function header(heading?: boolean, search?: null) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      <DesktopHeaderProvider>
        <DesktopHeader scrollerRef={{ current: null }} />
        <DesktopHeaderContent
          title="Home Cellar"
          heading={heading}
          search={search}
        />
      </DesktopHeaderProvider>,
    );
  });
  const lead = container.querySelector('[data-slot="header-lead"]');
  assert.ok(lead);
  return lead;
}

describe("DesktopHeaderContent title (F-34)", () => {
  test("by default the title is the page's h1", async () => {
    const lead = await header();
    assert.equal(lead.querySelector("h1")?.textContent, "Home Cellar");
  });

  test("heading={false} draws the title as text, no h1", async () => {
    const lead = await header(false);
    assert.equal(lead.querySelector("h1"), null);
    assert.equal(lead.querySelector("p")?.textContent, "Home Cellar");
  });
});

test("a page with its own search field takes the header's away (R-534)", async () => {
  const field = () => document.querySelector('input[type="search"]');
  await header();
  assert.ok(field());
  await act(async () => root?.unmount());
  await header(true, null);
  assert.equal(field(), null);
});
