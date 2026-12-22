/**
 * Bulk Finish on the bar itself: nothing to finish turns it off (R-8), and an
 * Undo that could not put every bottle back says so (R-12).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/c1/items" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
mock.module("next/navigation", () => ({
  useRouter: () => ({ push() {}, replace() {}, refresh() {} }),
  usePathname: () => "/cellars/c1/items",
  useSearchParams: () => new URLSearchParams(),
}));
type Toast = { message: string; description?: string; undo?: () => void };
const toasts: Toast[] = [];
mock.module("@/components/app/notify", () => ({
  UNDO_TOAST_MS: 5000,
  notify: (message: string, options: Omit<Toast, "message"> = {}) => {
    toasts.push({ message, ...options });
  },
}));
let offline = false;
globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  if (offline) throw new Error("offline");
  const { query = "", variables = {} } = JSON.parse(
    String(init?.body ?? "{}"),
  ) as { query?: string; variables?: { cellarItemId?: string } };
  const bottle = { __typename: "CellarItem", id: variables.cellarItemId };
  return Response.json({
    data: query.includes("emptyCellarItem(")
      ? { emptyCellarItem: bottle }
      : query.includes("updateCellarItem(")
        ? { updateCellarItem: bottle }
        : {},
  });
}) as typeof fetch;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { SelectBar } = await import("./SelectBar");
const client = new Client({
  url: "http://localhost/api/graphql",
  exchanges: [fetchExchange],
  preferGetMethod: false,
});

let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  offline = false;
  toasts.length = 0;
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const held = (id: string, finished: boolean) => ({
  key: id,
  name: id,
  bottleIds: [id],
  bottles: [{ id, location: null, finished }],
});
const draw = (picked: ReturnType<typeof held>[]) =>
  act(async () =>
    root.render(
      <Provider value={client}>
        <SelectBar
          cellarId="c1"
          canEdit
          picked={picked}
          all={picked}
          onSelectAll={() => {}}
          onClear={() => {}}
        />
      </Provider>,
    ),
  );
const finish = () => {
  const button = document.querySelector<HTMLButtonElement>(
    '[data-slot="cellar-select-finish"]',
  );
  assert.ok(button);
  return button;
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

describe("the bar's Finish", () => {
  test("is off when every ticked bottle is finished already", async () => {
    await draw([held("a", true)]);
    assert.equal(finish().disabled, true);
    await draw([held("a", true), held("b", false)]);
    assert.equal(finish().disabled, false);
  });

  test("says how many it finished, and when Undo could not put them back", async () => {
    await draw([held("a", true), held("b", false), held("c", false)]);
    await act(async () => {
      finish().click();
      await settle();
    });
    assert.equal(toasts[0]?.message, "Finished 2");
    assert.equal(toasts[0]?.description, "1 already finished");
    offline = true;
    await act(async () => {
      toasts[0]?.undo?.();
      await settle();
    });
    assert.equal(toasts[1]?.message, "Couldn't put them all back");
    assert.equal(toasts[1]?.description, "2 still finished");
  });
});
