/**
 * F-174 / H5-192: the rail's server HTML is the tree the client hydrates.
 * Add once read the clock on the server (`useWhere`), which left a prerender
 * hole at Add under Cache Components; #917 boxed it in its own boundary so
 * the nav survived. F-206 took the clock read off the server, so the boundary
 * went: Add renders in the rail's own tree, the server reads no clock for it,
 * and the `<nav>` holds every item with no Suspense boundary inside it.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

// Before the tooltip loads: it lays nothing out where there was no page.
GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
const { renderToString } = await import("react-dom/server");

let pathname = "/rankings";

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, back: () => {} }),
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
}));

let clockReads = 0;
const clock = { ...(await import("@/lib/clock")) };
mock.module("@/lib/clock", () => ({
  ...clock,
  now: () => {
    clockReads += 1;
    return clock.now();
  },
}));

const { SideRail } = await import("./SideRail");

const render = () => renderToString(<SideRail className="hidden md:flex" />);

describe("SideRail's server HTML (F-174, H5-192)", () => {
  test("the links, Add included, sit inside the rail's nav", () => {
    const html = render();
    assert.match(html, /<nav aria-label="Main" data-slot="side-rail"/);
    const nav = html.slice(html.indexOf("<nav"), html.indexOf("</nav>"));
    assert.match(nav, /data-slot="capture-button"/);
    assert.match(nav, /data-slot="me-tab"/);
  });

  test("no Suspense boundary inside the nav: Add never waits", () => {
    const html = render();
    const nav = html.slice(html.indexOf("<nav"), html.indexOf("</nav>"));
    assert.doesNotMatch(nav, /<!--\$/, "no boundary marker in the rail");
    assert.doesNotMatch(nav, /data-slot="add-frame"/);
  });

  test("the server render reads no clock (F-206)", () => {
    clockReads = 0;
    render();
    assert.equal(clockReads, 0);
  });
});

describe("the rail lights Me on Me's pages (F-59, WALK-B-18)", () => {
  for (const path of ["/me", "/me/settings", "/me/stamps"]) {
    test(`${path}: Me is current, in the filled tag`, () => {
      pathname = path;
      const html = render();
      pathname = "/rankings";
      assert.match(html, /data-slot="rail-me-lit"/);
      assert.match(html, /data-slot="me-tab"[^>]*aria-current="page"/);
      assert.equal(html.match(/aria-current="page"/g)?.length, 1);
    });
  }

  test("elsewhere, Me is not lit", () => {
    const html = render();
    assert.doesNotMatch(html, /data-slot="rail-me-lit"/);
  });
});

describe("R-604: a dialog handing focus back opens no tooltip", () => {
  for (const label of ["Add", "Keys"]) {
    test(`${label}: only a focus the keyboard gave it`, async () => {
      const { act } = await import("react");
      const { createRoot } = await import("react-dom/client");
      const host = document.body.appendChild(document.createElement("div"));
      const root = createRoot(host);
      await act(async () => root.render(<SideRail />));
      const item = [
        ...host.querySelectorAll<HTMLElement>("nav a, nav button"),
      ].find(
        (one) => (one.getAttribute("aria-label") ?? one.textContent) === label,
      );
      assert.ok(item);
      let isKeyboard = false;
      const matches = item.matches.bind(item);
      item.matches = (selector: string) =>
        selector === ":focus-visible" ? isKeyboard : matches(selector);
      const tip = () => document.querySelector('[data-slot="key-tooltip"]');
      await act(async () => item.focus());
      assert.ok(tip() === null);
      await act(async () => item.blur());
      isKeyboard = true;
      await act(async () => item.focus());
      assert.ok(tip() !== null);
      await act(async () => root.unmount());
      host.remove();
    });
  }
});
