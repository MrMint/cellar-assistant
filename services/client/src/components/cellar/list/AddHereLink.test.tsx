/** DESK-5: "Add an item" on an empty cellar, on a phone and at a desk. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/c1/items" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {}, prefetch: () => {} }),
  usePathname: () => "/cellars/c1/items",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { useProvideAddAction } =
  await import("@/components/app/overlays/app-keys");
const { EmptyShelf } = await import("./EmptyShelf");

const container = document.createElement("div");
document.body.append(container);
const root = createRoot(container);
afterEach(() => act(async () => root.render(null)));

/** The shell: from `md` it provides the Add dialog. */
function Shell({ desktop }: { desktop: boolean }) {
  useProvideAddAction(desktop ? () => {} : null);
  return <EmptyShelf cellarId="c1" cellarName="Attic" canAdd />;
}
const href = () => container.querySelector("a")?.getAttribute("href");

test("a phone goes to the cellar's own capture page", async () => {
  await act(async () => root.render(<Shell desktop={false} />));
  assert.equal(href(), "/cellars/c1/items/add");
});

test("a desk opens the Add dialog, set to this cellar", async () => {
  await act(async () => root.render(<Shell desktop />));
  assert.equal(href(), "/add?cellar=c1");
});
