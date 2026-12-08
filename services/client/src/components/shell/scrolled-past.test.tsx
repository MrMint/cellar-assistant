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
  /** Only a watched header (it has an id); a link's prefetch is not one. */
  observe(target: Element) {
    if (target.id === "") return;
    report = (isIntersecting) => this.callback([{ isIntersecting }]);
  }
  unobserve() {}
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

describe("Home's compact bar (FI1-11, H5-117)", () => {
  test("unseen and inert under the header; 'Home' and Me once it has gone", async () => {
    const { HomeCompactBar } = await import(
      "@/app/(authenticated)/(home)/HomeCompactBar"
    );
    const HOME_HEAD_ID = "home-head";
    const still = renderToStaticMarkup(
      <HomeCompactBar headId={HOME_HEAD_ID} />,
    );
    assert.match(
      still,
      /data-slot="home-compact-bar"[^>]*class="[^"]*\bfixed\b[^"]*\bopacity-0\b/,
    );
    assert.match(still, /\binert=""/);

    const head = document.createElement("div");
    head.id = HOME_HEAD_ID;
    document.body.append(head);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () =>
      root.render(<HomeCompactBar headId={HOME_HEAD_ID} />),
    );
    const bar = () => container.querySelector('[data-slot="home-compact-bar"]');
    assert.equal(bar()?.hasAttribute("data-show"), false);
    await act(async () => report?.(false));
    assert.equal(bar()?.hasAttribute("data-show"), true);
    assert.equal(bar()?.hasAttribute("inert"), false);
    assert.equal(bar()?.textContent, "Home");
    assert.ok(bar()?.querySelector('a[data-slot="me-avatar"][href="/me"]'));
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
