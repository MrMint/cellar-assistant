/**
 * F-102 (H-45): Home's Scan and Photo open `/search?with=scan|photo`, and the
 * search page opens its scan or photo sheet for them, then drops `with` from
 * the URL so Back or a reload doesn't open it again. The sheet itself is
 * stood in (it needs a camera).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { after, afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/search?with=scan" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

const calls: ["push" | "replace", string][] = [];
// Like Next's router: a navigation writes its own history state, which
// carries no overlay's key over.
const router = {
  push: (href: string) => {
    calls.push(["push", href]);
    window.history.pushState({ __NA: true }, "", href);
  },
  replace: (href: string) => {
    calls.push(["replace", href]);
    window.history.replaceState({ __NA: true }, "", href);
  },
  refresh: () => {},
  prefetch: () => {},
  back: () => {},
  forward: () => {},
};
mock.module("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/search",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("../common/BarcodeScanner", () => ({
  BarcodeScanner: ({
    mode,
    onBarcode,
  }: {
    mode: string;
    onBarcode: (code: { text: string; type: string }) => void;
  }) => (
    <div data-test-sheet={mode}>
      <button
        type="button"
        data-test-read
        onClick={() => onBarcode({ text: "5010677850100", type: "EAN_13" })}
      />
    </div>
  ),
}));

const { act, Activity } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider } = await import("urql");
const { SearchPageLayout } = await import("./SearchPageLayout");
const { scanModeFromParam } = await import("./search-navigation");

const urql = new Client({ url: "http://test.invalid/graphql", exchanges: [] });
let container: HTMLElement;
let root: ReturnType<typeof createRoot> | null = null;

const render = async (
  openWith: "barcode" | "photo" | null,
  mode: "visible" | "hidden" = "visible",
) => {
  // Next keeps a route it leaves mounted in a hidden <Activity> (Cache
  // Components); `mode` stands in for leaving the page and coming back.
  await act(async () => {
    root?.render(
      <Provider value={urql}>
        <Activity mode={mode}>
          <SearchPageLayout urlQuery={null} landing={null} openWith={openWith}>
            <p>look in</p>
          </SearchPageLayout>
        </Activity>
      </Provider>,
    );
    await new Promise((r) => setTimeout(r, 10));
  });
};

const mount = async (openWith: "barcode" | "photo" | null) => {
  calls.length = 0;
  // A fresh entry: no layer left over from the last test.
  window.history.replaceState(null, "");
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await render(openWith);
};

after(async () => {
  await GlobalRegistrator.unregister();
});

afterEach(async () => {
  if (root === null) return;
  const mounted = root;
  await act(async () => mounted.unmount());
  root = null;
  container.remove();
});

describe("?with= (F-102)", () => {
  test("Home's links name the sheet to open", () => {
    assert.equal(scanModeFromParam("scan"), "barcode");
    assert.equal(scanModeFromParam("photo"), "photo");
    assert.equal(scanModeFromParam(["photo", "scan"]), "photo");
    assert.equal(scanModeFromParam("x"), null);
    assert.equal(scanModeFromParam(undefined), null);
  });

  test("?with=scan opens the scan sheet and drops with from the URL", async () => {
    await mount("barcode");
    assert.ok(container.querySelector('[data-test-sheet="barcode"]'));
    assert.deepEqual(calls, [["replace", "/search"]]);
  });

  test("?with=photo opens the photo sheet", async () => {
    await mount("photo");
    assert.ok(container.querySelector('[data-test-sheet="photo"]'));
  });

  test("without it, no sheet and no navigation", async () => {
    await mount(null);
    assert.equal(container.querySelector("[data-test-sheet]"), null);
    assert.deepEqual(calls, []);
  });

  test("leaving with the sheet open does not open it on the next visit", async () => {
    await mount(null);
    const scan = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Scan a barcode"]',
    );
    await act(async () => scan?.click());
    assert.ok(container.querySelector('[data-test-sheet="barcode"]'));
    // Back to Home with the camera up, then Home's field for a text search.
    await render(null, "hidden");
    await render(null, "visible");
    assert.equal(container.querySelector("[data-test-sheet]"), null);
  });

  test("Back closes the sheet and stays on search", async () => {
    await mount(null);
    const scan = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Scan a barcode"]',
    );
    await act(async () => scan?.click());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    assert.ok(
      (window.history.state as Record<string, unknown> | null)?.caOverlay,
      "opening the sheet pushed an entry for Back to take",
    );
    await act(async () => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    assert.equal(container.querySelector("[data-test-sheet]"), null);
  });

  test("?with=: the sheet claims its Back entry only once with has left the URL", async () => {
    await mount("barcode");
    const overlay = () =>
      (window.history.state as Record<string, unknown> | null)?.caOverlay;
    // Next's replace would overwrite an entry pushed before it lands, and
    // Back would then reach ?with=scan and open the camera again.
    assert.equal(overlay(), undefined);
    await render(null);
    assert.ok(overlay(), "pushed once the replace has landed");
  });

  test("a scan replaces the sheet's Back entry with its results", async () => {
    await mount(null);
    const scan = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Scan a barcode"]',
    );
    await act(async () => scan?.click());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    const realBack = window.history.back.bind(window.history);
    window.history.back = () => {
      calls.push(["back" as "push", ""]);
      // happy-dom's back is not a real traversal: answer as a browser would.
      window.dispatchEvent(new PopStateEvent("popstate"));
    };
    calls.length = 0;
    try {
      await act(async () =>
        container.querySelector<HTMLButtonElement>("[data-test-read]")?.click(),
      );
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
    } finally {
      window.history.back = realBack;
    }
    // No pop-then-push (it raced Next's popstate): Back from the results is
    // search, and nothing pops them.
    assert.deepEqual(calls, [["replace", "/search?barcode=5010677850100"]]);
    assert.equal(container.querySelector("[data-test-sheet]"), null);
  });
});
