/**
 * Home-desktop § Keys: on the search page `[` and `]` move to the previous
 * and next Look in tab (ScopeRail), from `md` up only. Keys go through the
 * app's own `handleAppKey`.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/search?q=rye" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let wide = true;
const pushed: string[] = [];
const realMediaQuery = await import("@/hooks/useMediaQuery");
mock.module("@/hooks/useMediaQuery", () => ({
  ...realMediaQuery,
  useMediaQuery: () => wide,
}));
mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => ({ push: (href: string) => pushed.push(href) }),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: (href: string) => pushed.push(href) }),
  usePathname: () => "/search",
  useSearchParams: () => new URLSearchParams("q=rye"),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { handleAppKey } = await import("@/components/app/overlays/app-keys");
const { ScopeRail } = await import("./ScopeRail");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

const press = async (key: string) => {
  let handled = false;
  await act(async () => {
    handled = handleAppKey(
      {
        key,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        target: document.body,
        preventDefault: () => {},
      },
      { navigate: () => {}, openKeys: () => {}, focusSearch: () => true },
      { armed: false },
    );
  });
  return handled;
};

const counts = [
  { section: "items" as const, label: "5" },
  { section: "places" as const, label: "3" },
];

beforeEach(() => {
  wide = true;
  pushed.length = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});
after(async () => {
  await GlobalRegistrator.unregister();
});

describe("ScopeRail · [ and ] (Home-desktop keys)", () => {
  test("] goes to the next tab and [ to the previous, holding at the ends", async () => {
    await act(async () =>
      root.render(<ScopeRail query="rye" focus="items" counts={counts} />),
    );
    assert.equal(await press("]"), true);
    assert.equal(await press("["), true);
    assert.deepEqual(pushed, ["/search?q=rye&in=places", "/search?q=rye"]);
  });

  test("at the last tab ] is left to the app", async () => {
    await act(async () =>
      root.render(<ScopeRail query="rye" focus="places" counts={counts} />),
    );
    assert.equal(await press("]"), false);
    assert.deepEqual(pushed, []);
  });

  test("on a phone the keys are off", async () => {
    wide = false;
    await act(async () =>
      root.render(<ScopeRail query="rye" focus={null} counts={counts} />),
    );
    assert.equal(await press("]"), false);
  });
});
