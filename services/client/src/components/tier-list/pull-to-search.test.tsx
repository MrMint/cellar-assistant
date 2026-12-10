/**
 * LST-6: pulling down from the top reveals the list's search without
 * focusing it (no keyboard on a phone); "/" reveals and focuses it.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof window === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/tier-lists/tl-1" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("@/lib/feedback", () => ({ feedback: () => {} }));

const React = await import("react");
const { act, useRef } = React;
const { createRoot } = await import("react-dom/client");
const { PULL_TO_SEARCH_PX, usePullToSearch } = await import("./pull-to-search");

function Harness({ query = "" }: { query?: string }) {
  const pageRef = useRef<HTMLDivElement>(null);
  const search = usePullToSearch(pageRef, true, query);
  return (
    <div data-app-scroller="">
      <div ref={pageRef} data-testid="page">
        {(search.open || query !== "") && (
          <div ref={search.fieldRef} data-testid="field">
            <input
              aria-label="Search this list"
              ref={search.inputRef}
              onBlur={search.onBlur}
              readOnly
            />
          </div>
        )}
        <div data-testid="rows">rows</div>
      </div>
    </div>
  );
}

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const page = () => container.querySelector<HTMLElement>("[data-testid=page]");
const scroller = () =>
  container.querySelector<HTMLElement>("[data-app-scroller]");
const input = () =>
  container.querySelector<HTMLInputElement>("[aria-label='Search this list']");

function touch(type: string, y: number, x = 100) {
  const event = new Event(type, { bubbles: true });
  const touches = type === "touchend" ? [] : [{ clientX: x, clientY: y }];
  Object.defineProperty(event, "touches", { value: touches });
  page()?.dispatchEvent(event);
}

async function pull(distance = PULL_TO_SEARCH_PX + 20) {
  await act(async () => {
    touch("touchstart", 100);
    touch("touchmove", 100 + distance / 2);
    touch("touchmove", 100 + distance);
    touch("touchend", 100 + distance);
  });
}

beforeEach(async () => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<Harness />));
  // A real scroll event would stamp the "last moved" time; let it settle.
  await new Promise((resolve) => setTimeout(resolve, 250));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("pull to search (LST-6)", () => {
  test("a pull from the top reveals the field without focusing it", async () => {
    assert.equal(input(), null);
    await pull();
    const field = input();
    assert.ok(field, "the pull revealed the field");
    assert.notEqual(document.activeElement, field, "no keyboard on a pull");
    assert.equal(field.autofocus, false);
  });

  test('"/" reveals the field and focuses it', async () => {
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "/", bubbles: true }),
      );
    });
    const field = input();
    assert.ok(field, '"/" revealed the field');
    assert.equal(document.activeElement, field);
  });

  test('"/" focuses a field a pull already revealed', async () => {
    await pull();
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "/", bubbles: true }),
      );
    });
    assert.equal(document.activeElement, input());
  });

  test("a short pull, or a sideways one, reveals nothing", async () => {
    await pull(PULL_TO_SEARCH_PX - 10);
    assert.equal(input(), null);
    await act(async () => {
      touch("touchstart", 100, 100);
      touch("touchmove", 100 + PULL_TO_SEARCH_PX + 10, 300);
      touch("touchend", 0);
    });
    assert.equal(input(), null);
  });

  test("a drag that starts mid-list reveals nothing", async () => {
    const el = scroller();
    assert.ok(el);
    el.scrollTop = 400;
    await pull();
    assert.equal(input(), null);
  });

  test("a drag whose list moves under it reveals nothing", async () => {
    const el = scroller();
    assert.ok(el);
    await act(async () => {
      touch("touchstart", 100);
      el.scrollTop = 30;
      touch("touchmove", 100 + PULL_TO_SEARCH_PX + 20);
      el.scrollTop = 0;
      touch("touchmove", 100 + PULL_TO_SEARCH_PX + 40);
    });
    assert.equal(input(), null);
  });

  test("a touch that catches a fling at the top reveals nothing", async () => {
    const el = scroller();
    assert.ok(el);
    await act(async () => {
      el.dispatchEvent(new Event("scroll"));
    });
    await pull();
    assert.equal(input(), null);
  });

  test("an unused revealed field closes once scrolled out of view", async () => {
    await pull();
    const field = container.querySelector<HTMLElement>("[data-testid=field]");
    const el = scroller();
    assert.ok(field && el);
    // Still on screen: it stays.
    field.getBoundingClientRect = () => ({ top: 0, bottom: 44 }) as DOMRect;
    await act(async () => {
      el.dispatchEvent(new Event("scroll"));
    });
    assert.ok(input(), "a field in view stays");
    // Scrolled above the scroller's top: it goes.
    field.getBoundingClientRect = () => ({ top: -100, bottom: -56 }) as DOMRect;
    await act(async () => {
      el.dispatchEvent(new Event("scroll"));
    });
    assert.equal(input(), null);
  });

  /**
   * The field (44) and its gap (12) close 300px down. A browser that anchors
   * scrolling moves scrollTop back by 56 itself once the field is gone;
   * one that doesn't leaves it. Either way the rows end up where they were:
   * scrollTop 244, never 188 (moved twice) or 300 (not at all).
   */
  for (const anchors of [true, false]) {
    test(`a closing field moves the rows not at all (browser anchoring: ${anchors})`, async () => {
      await pull();
      const field = container.querySelector<HTMLElement>("[data-testid=field]");
      const rows = container.querySelector<HTMLElement>("[data-testid=rows]");
      const el = scroller();
      assert.ok(field && rows && el);
      let value = 300;
      let anchored = false;
      Object.defineProperty(el, "scrollTop", {
        configurable: true,
        get: () => {
          if (anchors && !anchored && !field.isConnected) {
            anchored = true;
            value -= 56;
          }
          return value;
        },
        set: (next: number) => {
          value = next;
        },
      });
      field.getBoundingClientRect = () =>
        ({ top: -300, bottom: -256 }) as DOMRect;
      rows.getBoundingClientRect = () =>
        ({ top: -244, bottom: 400 }) as DOMRect;
      await act(async () => {
        el.dispatchEvent(new Event("scroll"));
      });
      assert.equal(input(), null, "the field closed");
      assert.equal(el.scrollTop, 244);
    });
  }

  test("an empty field the user focused closes on blur", async () => {
    await pull();
    const field = input();
    assert.ok(field);
    await act(async () => field.focus());
    await act(async () => field.blur());
    assert.equal(input(), null);
  });
});
