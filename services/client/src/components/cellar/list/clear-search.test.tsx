/**
 * R-535: on a phone the empty state's Clear search empties the field too. The
 * field keeps its own words, so clearing the URL alone left them standing.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/c1/items" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => {};
// A phone: no `min-width` query matches.
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  addEventListener: () => {},
  removeEventListener: () => {},
})) as unknown as typeof window.matchMedia;

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    refresh: () => {},
    back: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/cellars/c1/items",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider } = await import("urql");
const { NuqsTestingAdapter } = await import("nuqs/adapters/testing");
const { TooltipProvider } = await import("@/components/ui/tooltip");
const { CellarList } = await import("./CellarList");

test("R-535: Clear search empties the field, keeps the focus and drops the search", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const searches: (string | null)[] = [];
  await act(async () =>
    root.render(
      <Provider
        value={
          new Client({ url: "http://test.invalid/graphql", exchanges: [] })
        }
      >
        <NuqsTestingAdapter
          searchParams="?search=zzqx"
          onUrlUpdate={({ searchParams }) =>
            searches.push(searchParams.get("search"))
          }
        >
          <TooltipProvider>
            <CellarList
              source={{ kind: "cellar", id: "c1", name: "Home" }}
              bottles={[]}
              bottleCount={2}
              capped={false}
              search="zzqx"
              status="in-cellar"
              statusCounts={{ "in-cellar": 2, finished: 0, all: 2 }}
              needsDetails={0}
              canEdit
            />
          </TooltipProvider>
        </NuqsTestingAdapter>
      </Provider>,
    ),
  );
  const field = container.querySelector<HTMLInputElement>(
    '[data-slot="cellar-list-toolbar"] input[type="search"]',
  );
  assert.equal(field?.value, "zzqx");
  const clear = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Clear search",
  );
  assert.ok(clear);
  await act(async () => {
    clear.click();
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
  assert.equal(field?.value, "");
  assert.ok(document.activeElement === field);
  assert.equal(searches.at(-1), null);
  await act(async () => root.unmount());
});
