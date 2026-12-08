/**
 * FI1-11: Me's compact sticky bar. `useScrolledPast` says when the page's
 * own header has left the view; `MeBack` then names the page ("< Me").
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof window === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/me" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({ push() {}, replace() {}, back() {}, prefetch() {} }),
  usePathname: () => "/me",
  useSearchParams: () => new URLSearchParams(),
}));

/** A stand-in observer the test drives: one instance per `observe`. */
let report: ((intersecting: boolean) => void) | null = null;
class FakeObserver {
  constructor(
    private readonly callback: (entries: { isIntersecting: boolean }[]) => void,
  ) {}
  observe() {
    report = (isIntersecting) => this.callback([{ isIntersecting }]);
  }
  disconnect() {
    report = null;
  }
}
(globalThis as { IntersectionObserver?: unknown }).IntersectionObserver =
  FakeObserver;

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { renderToStaticMarkup } = await import("react-dom/server");
const { useScrolledPast } = await import("./scrolled-past");
const { MeBack } = await import("@/app/(authenticated)/me/MeBack");

describe("useScrolledPast (FI1-11)", () => {
  test("false while the header shows, true once it has scrolled away", async () => {
    const head = document.createElement("header");
    head.id = "watched";
    document.body.append(head);
    let past: boolean | undefined;
    const Probe = () => {
      past = useScrolledPast("watched");
      return null;
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(React.createElement(Probe)));
    assert.equal(past, false);
    await act(async () => report?.(false));
    assert.equal(past, true);
    await act(async () => report?.(true));
    assert.equal(past, false);
    await act(async () => root.unmount());
    container.remove();
    head.remove();
  });
});

describe("Me's bar (FI1-11)", () => {
  test("sticks, and its 'Me' shows only once the header has gone", async () => {
    const still = renderToStaticMarkup(<MeBack />);
    assert.match(still, /data-slot="app-bar"[^>]*class="[^"]*\bsticky\b/);
    assert.match(
      still,
      /data-slot="me-compact-title"[^>]*class="[^"]*opacity-0/,
    );

    const head = document.createElement("header");
    head.id = "me-head";
    document.body.append(head);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<MeBack />));
    const title = () =>
      container.querySelector('[data-slot="me-compact-title"]');
    assert.equal(title()?.hasAttribute("data-show"), false);
    await act(async () => report?.(false));
    assert.equal(title()?.hasAttribute("data-show"), true);
    assert.equal(title()?.textContent, "Me");
    await act(async () => root.unmount());
    container.remove();
    head.remove();
  });
});
