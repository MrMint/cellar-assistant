/**
 * Next in a pane: the wait is counted for each bottle (R-366), and in
 * search's pane too a pour's toast keeps "Rate it" (R-367).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/search?q=demo" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => {};

mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} }),
  usePathname: () => "/search",
  useSearchParams: () => new URLSearchParams(),
}));
const realMediaQuery = await import("@/hooks/useMediaQuery");
mock.module("@/hooks/useMediaQuery", () => ({
  ...realMediaQuery,
  useMediaQuery: () => true,
}));
// The pane's frame is not what this is about: its body, and Next.
mock.module("@/components/app/overlays/DesktopPane", () => ({
  DesktopPane: (props: {
    open: boolean;
    onNext?: () => void;
    children?: React.ReactNode;
  }) =>
    !props.open ? null : (
      <aside>
        <button type="button" data-next onClick={props.onNext} />
        {props.children}
      </aside>
    ),
}));
/** Every toast as it was raised, or raised again. */
const said: { message: string; rate: boolean }[] = [];
const realNotify = await import("@/components/app/notify");
mock.module("@/components/app/notify", () => ({
  ...realNotify,
  notify: (message: string, options?: { secondAction?: unknown }) => {
    said.push({ message, rate: options?.secondAction !== undefined });
    return 1;
  },
}));
const { useItemPaneSource } = {
  ...(await import("@/components/item/ItemPane")),
};
const { RatePourProvider, useSayPoured } =
  await import("@/components/pour/rate-pour");
/** As `ItemPane`: a provider of its own round a body that pours. */
const Pour = () => {
  const say = useSayPoured();
  return (
    <button
      type="button"
      data-pour
      onClick={() =>
        say("Finished", { undo: () => {} }, {
          entryId: "e1",
          at: "2026-01-01T00:00:00Z",
          subject: { itemName: "Demo Red" },
        } as unknown as Parameters<typeof say>[2])
      }
    />
  );
};
mock.module("@/components/item/ItemPane", () => ({
  ItemPane: () => (
    <RatePourProvider>
      <Pour />
    </RatePourProvider>
  ),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { SearchQuickLook } =
  await import("@/components/search/sections/SearchQuickLook");

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  said.length = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

test("each bottle's wait is its own half second", async () => {
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    preferGetMethod: false,
    // It never answers.
    fetch: (() => new Promise(() => {})) as unknown as typeof fetch,
  });
  const Wait = ({ id }: { id: string }) => {
    const { waiting, slow } = useItemPaneSource(id, "BEER");
    return <p>{`${waiting} ${slow}`}</p>;
  };
  const show = (id: string) =>
    act(async () =>
      root.render(
        <Provider value={client}>
          <Wait id={id} />
        </Provider>,
      ),
    );
  await show("i1");
  await wait(350);
  await show("i2");
  await wait(350);
  assert.equal(host.textContent, "true false", "i2 has waited 0.35 s");
  await wait(250);
  assert.equal(host.textContent, "true true");
  await show("i3");
  assert.equal(host.textContent, "true false", "i3 has only begun");
});

test("in search's pane, Rate it stays on the toast through Next", async () => {
  const row = (n: number) => ({
    key: `c1:b${n}`,
    title: `Demo ${n}`,
    href: `/cellars/c1/wines/b${n}`,
    thumb: { kind: "item", itemType: "WINE" } as const,
    look: {
      kind: "item",
      itemId: `w${n}`,
      itemType: "WINE",
      cellarId: "c1",
    } as const,
  });
  const show = (rows: ReturnType<typeof row>[]) =>
    act(async () =>
      root.render(
        <SearchQuickLook search="demo" rows={rows}>
          <p>rows</p>
        </SearchQuickLook>,
      ),
    );
  await show([row(1), row(2)]);
  await wait(20);
  await act(async () =>
    host.querySelector<HTMLElement>("[data-pour]")?.click(),
  );
  assert.deepEqual(said, [{ message: "Finished", rate: true }]);
  await act(async () =>
    host.querySelector<HTMLElement>("[data-next]")?.click(),
  );
  await wait(20);
  assert.deepEqual(said, [{ message: "Finished", rate: true }]);
  // R-446: nor does it go with a row that leaves the list, pane and all.
  await show([row(1)]);
  await wait(20);
  assert.equal(host.querySelector("aside") === null, true);
  assert.deepEqual(said, [{ message: "Finished", rate: true }]);
  // The search gone, there is nowhere left to rate it.
  await act(async () => root.render(null));
  assert.deepEqual(said.at(-1), { message: "Finished", rate: false });
});
