/**
 * F-174: the rail's server HTML is the tree the client hydrates. Add reads
 * where you are, and the clock with it (`useWhere`), so under Cache
 * Components the prerender leaves a hole at Add. Left under the `<nav>`, the
 * resumed HTML held the rail's items with no `<nav data-slot="side-rail">`
 * around them, and every shell route failed hydration (React #418). Add
 * waits inside its own boundary, so the nav and the rest of the rail never
 * wait on it. A suspending Add stands in for the hole here.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { Suspense } from "react";
import { renderToString } from "react-dom/server";

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, back: () => {} }),
  usePathname: () => "/rankings",
  useSearchParams: () => new URLSearchParams(),
}));

const pending = new Promise<never>(() => {});
let addWaits = false;
const TabBar = { ...(await import("./TabBar")) };
const RealCaptureButton = TabBar.CaptureButton;
mock.module("./TabBar", () => ({
  ...TabBar,
  CaptureButton: (props: Parameters<typeof RealCaptureButton>[0]) => {
    if (addWaits) throw pending;
    return <RealCaptureButton {...props} />;
  },
}));

const { SideRail } = await import("./SideRail");

const render = () =>
  renderToString(
    <Suspense fallback={<div data-slot="rail-frame" />}>
      <SideRail className="hidden md:flex" />
    </Suspense>,
  );

describe("SideRail's server HTML (F-174)", () => {
  test("the links sit inside the rail's nav", () => {
    addWaits = false;
    const html = render();
    assert.match(html, /<nav aria-label="Main" data-slot="side-rail"/);
    assert.match(html, /data-slot="capture-button"/);
  });

  test("an Add that waits leaves the nav and the rest of the rail drawn", () => {
    addWaits = true;
    const html = render();
    assert.doesNotMatch(html, /data-slot="rail-frame"/, "the rail never waits");
    assert.match(html, /<nav aria-label="Main" data-slot="side-rail"/);
    assert.match(html, /data-slot="add-frame"/);
    assert.match(html, /data-slot="me-tab"/);
  });
});
