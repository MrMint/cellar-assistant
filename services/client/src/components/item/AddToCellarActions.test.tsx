/**
 * F-125 (H5-84, Cellars-Bottles `nocellar`): with no cellar of the viewer's
 * the add sheet draws the board's empty frame — "No cellar yet", "Make one,
 * then add this." and one solid Make a cellar to New cellar — and offers no
 * add, so nothing can be written anywhere.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/beers/b1" });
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

const mutations: string[] = [];
// The real module under the stand-ins, so any other import still resolves.
const realUrql = await import("urql");
mock.module("urql", () => ({
  ...realUrql,
  useQuery: () => [{ data: undefined, fetching: false }, () => {}],
  useMutation: (doc: { definitions: { name?: { value: string } }[] }) => [
    { fetching: false },
    async () => {
      mutations.push(doc.definitions[0]?.name?.value ?? "");
      return {};
    },
  ],
  useClient: () => ({}),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  usePathname: () => "/beers/b1",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { AddToCellarSheet } = await import("./AddToCellarActions");

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  mutations.length = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

const dialog = () => document.querySelector('[role="dialog"]');

describe("the add sheet with no cellar (F-125)", () => {
  test("draws No cellar yet with Make a cellar, and no add", async () => {
    await act(async () => {
      root.render(
        <AddToCellarSheet
          open
          onOpenChange={() => {}}
          itemId="b1"
          itemType="BEER"
          cellars={[]}
        />,
      );
    });
    const sheet = dialog();
    assert.ok(sheet, "no sheet");
    const text = sheet.textContent ?? "";
    assert.match(text, /No cellar yet/);
    assert.match(text, /Make one, then add this\./);
    const make = [...sheet.querySelectorAll("a")].find(
      (a) => a.textContent === "Make a cellar",
    );
    assert.equal(make?.getAttribute("href"), "/cellars/add");
    assert.doesNotMatch(text, /Add a beer|Add to Cellar/);
    assert.deepEqual(mutations, []);
  });

  test("while the cellars load it says so, not 'no cellar'", async () => {
    await act(async () => {
      root.render(
        <AddToCellarSheet
          open
          onOpenChange={() => {}}
          itemId="b1"
          itemType="BEER"
          cellars={undefined}
        />,
      );
    });
    const text = dialog()?.textContent ?? "";
    assert.match(text, /Finding your cellars/);
    assert.doesNotMatch(text, /No cellar yet/);
  });
});
