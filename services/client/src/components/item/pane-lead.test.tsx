/**
 * F-201 (V2-fid-16, Home-desktop `search`): the search item pane leads with
 * the title, then Check in (solid) and Add to a list, then In your cellars;
 * the rating and note follow. The bottle block's own Check in steps aside so
 * the pane draws one. The cellar pane (`paneLead` unset) keeps its order.
 *
 * The sections are stood in for, to read their order and the props given.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/search?q=whiskey" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const logged: unknown[] = [];
const marker =
  (slot: string) =>
  (props: Record<string, unknown> = {}) => (
    <div
      data-mark={slot}
      data-hide-check-in={props.hideCheckIn === true ? "yes" : undefined}
      data-has-add={props.add != null ? "yes" : undefined}
    />
  );

mock.module("./TasteHeader", () => ({ TasteHeader: marker("rating") }));
mock.module("@/components/review/AddReview", () => ({
  AddReview: marker("note"),
}));
mock.module("./LoveButton", () => ({ LoveButton: marker("heart") }));
mock.module("./YourBottles", () => ({ YourBottles: marker("bottles") }));
mock.module("./ItemTierLists", () => ({ ItemTierLists: marker("rank") }));
mock.module("./ItemReviews", () => ({ ItemReviews: marker("reviews") }));
mock.module("@/components/drink-log/YourLog", () => ({
  YourLog: marker("log"),
}));
mock.module("./SeenAtSection", () => ({ SeenAtSection: marker("seen") }));
mock.module("./ItemFacts", () => ({ ItemFacts: marker("facts") }));
// Main's #963 flavour profile queries; it draws nothing in these orders.
mock.module("./FlavorSection", () => ({ FlavorSection: () => null }));
mock.module("@/components/bar/ItemCocktails", () => ({
  ItemCocktails: marker("cocktails"),
}));
mock.module("./ItemRecipes", () => ({ ItemRecipes: marker("recipes") }));
mock.module("./parts/ItemTop", () => ({ ItemTop: marker("top") }));
mock.module("./ItemImageWithCaptureClient", () => ({
  ItemImageWithCaptureClient: marker("photo"),
}));
mock.module("./ItemHero", () => ({
  ItemHero: ({ name }: { name: string }) => <h2 data-mark="title">{name}</h2>,
  CheckCard: marker("check-card"),
}));
mock.module("./parts/AddToListButton", () => ({
  AddToListButton: () => (
    <button type="button" data-mark="add-to-list">
      Add to a list
    </button>
  ),
}));
mock.module("./ItemActions", () => ({
  ItemActionsProvider: ({ children }: { children: unknown }) => children,
  useItemActions: () => ({
    logDrink: (bottle?: unknown) => logged.push(bottle),
    pour: () => {},
    logVersion: 0,
    changed: () => {},
  }),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ItemPageView } = await import("./ItemPageView");

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  logged.length = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const item = {
  itemId: "s1",
  type: "SPIRIT",
  name: "Chattanooga Whiskey 1816 Reserve",
  brands: [],
  image: null,
  meta: null,
  subTitlePhrases: [],
  description: null,
  checks: [],
  myReview: null,
  friends: { average: null, count: 0 },
  everyone: { average: null, count: 0 },
  isFavorite: false,
  reviews: [],
  facts: [],
} as unknown as Parameters<typeof ItemPageView>[0]["item"];

const render = async (paneLead: boolean) => {
  await act(async () => {
    root.render(
      <ItemPageView
        item={item}
        bottles={[]}
        parent="/"
        tierLists={[]}
        recipes={[]}
        addableCellars={[]}
        editHref={null}
        pane
        paneLead={paneLead}
      />,
    );
  });
};

const order = () =>
  [
    ...host.querySelectorAll<HTMLElement>(
      "[data-mark], [data-slot='item-pane-lead'] button",
    ),
  ].map((el) => el.dataset.mark ?? el.textContent?.trim() ?? "");

describe("the search pane's lead (F-201)", () => {
  test("title, then Check in and Add to a list, then In your cellars, then the rating", async () => {
    await render(true);
    const seen = order();
    const at = (name: string) => seen.indexOf(name);
    assert.ok(at("title") >= 0, "the title");
    assert.ok(at("Check in") > at("title"), "Check in under the title");
    assert.ok(at("add-to-list") > at("Check in"), "Add to a list beside it");
    assert.ok(at("bottles") > at("add-to-list"), "then In your cellars");
    assert.ok(at("rating") > at("bottles"), "the rating follows");
    assert.ok(at("note") > at("bottles"), "the note follows");
  });

  test("Check in is the solid one, and the pane draws only one", async () => {
    await render(true);
    const lead = host.querySelector("[data-slot='item-pane-lead']");
    const checkIn = [...(lead?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent?.trim() === "Check in",
    );
    assert.ok(checkIn);
    assert.equal(checkIn.getAttribute("data-variant") ?? "default", "default");
    assert.equal(
      host
        .querySelector("[data-mark='bottles']")
        ?.getAttribute("data-hide-check-in"),
      "yes",
      "the bottle block's Check in steps aside",
    );
    // Add to a list is in the lead, so Your rank's own add goes.
    assert.equal(
      host.querySelector("[data-mark='rank']")?.getAttribute("data-has-add"),
      null,
    );
    await act(async () => checkIn.click());
    assert.deepEqual(logged, [undefined], "logs from the default bottle");
  });

  test("without paneLead the pane keeps its order and its bottle block's Check in", async () => {
    await render(false);
    assert.equal(host.querySelector("[data-slot='item-pane-lead']"), null);
    const seen = order();
    assert.ok(seen.indexOf("rating") < seen.indexOf("bottles"));
    assert.equal(
      host
        .querySelector("[data-mark='bottles']")
        ?.getAttribute("data-hide-check-in"),
      null,
    );
  });
});
