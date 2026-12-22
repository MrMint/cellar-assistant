/**
 * HOME-16: the search page is never blank. With nothing opened before it
 * says what search finds, and a chosen section says what to type.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/search" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const auth = await import("@/lib/api/auth-client");
mock.module("@/lib/api/auth-client", () => ({
  ...auth,
  useSession: () => ({
    session: { user: { id: "viewer-1" } },
    status: "ready",
    refresh: async () => {},
    signOut: async () => {},
  }),
}));
mock.module("./ClientSearchInterface", () => ({
  ClientSearchInterface: () => <input />,
}));
mock.module("./NearbyPlaces", () => ({
  NearbyPlaces: () => <p data-nearby />,
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {} }),
  usePathname: () => "/search",
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { SearchRecents } = await import("./SearchRecents");
const { SearchPageLayout } = await import("./SearchPageLayout");

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  window.localStorage.clear();
});
after(async () => {
  await GlobalRegistrator.unregister();
});

const hint = () => host.querySelector("[data-search-hint]")?.textContent;

describe("HOME-16: nothing typed yet", () => {
  test("no recents: what search finds; with one, the recents", async () => {
    await act(async () => root.render(<SearchRecents />));
    assert.equal(hint(), "Find items, places, lists, recipes and people.");

    window.localStorage.setItem(
      "ca.search.recents:viewer-1",
      JSON.stringify([
        {
          key: "places:p1",
          section: "places",
          title: "Copper Still",
          line: "Place",
          href: "/places/p1",
          thumb: { kind: "icon", icon: "place" },
        },
      ]),
    );
    await act(async () => root.render(<SearchRecents key="again" />));
    assert.equal(hint(), undefined);
    assert.match(host.textContent ?? "", /Copper Still/);
  });

  const landing = (props: object) =>
    act(async () =>
      root.render(
        <SearchPageLayout urlQuery={null} landing={null} {...props}>
          {null}
        </SearchPageLayout>,
      ),
    );

  test("a chosen section says what to type; Places adds the ones near you", async () => {
    await landing({ scope: "recipes" });
    assert.equal(hint(), "Type above to find recipes.");
    assert.equal(host.querySelector("[data-nearby]"), null);
    await landing({ scope: "places" });
    assert.ok(host.querySelector("[data-nearby]"));
    await landing({ scope: "places", urlQuery: "bar" });
    assert.equal(hint(), undefined);
  });
});
