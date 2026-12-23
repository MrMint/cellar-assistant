/**
 * The place page against a stand-in API that remembers its writes (happy-dom,
 * the real page, urql over a stubbed `fetch`): MAP-4 and MAP-34 (a change to
 * the viewer's lists shows at once; removal is undone by its own edit),
 * MAP-3 (closed for good), MAP-18, MAP-19, MAP-23 and DESK-19.
 */
import { spyOn } from "bun:test";
import assert from "node:assert/strict";
import { after, afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (!GlobalRegistrator.isRegistered) {
  GlobalRegistrator.register({ url: "http://localhost/places/p1" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = false;
let width = 390;
/** What the page's width queries tell when the phone is turned. */
const turned = new Set<() => void>();
window.matchMedia = ((query: string) => {
  const min = Number(/min-width:\s*([\d.]+)/.exec(query)?.[1] ?? 0);
  return {
    matches: query.includes("min-width") && width >= min,
    media: query,
    addEventListener: (_: string, hear: (event: unknown) => void) =>
      turned.add(() =>
        hear({ matches: query.includes("min-width") && width >= min }),
      ),
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  };
}) as unknown as typeof window.matchMedia;

type Toast = { message: string; undo?: () => void };
let toasts: Toast[] = [];
const notifyModule = await import("@/components/app/notify");
const notifySpy = spyOn(notifyModule, "notify").mockImplementation(
  (message: string, options?: { undo?: () => void }) => {
    toasts.push({ message, undo: options?.undo });
    return message;
  },
);
const listModal = await import("@/components/tier-list/AddToTierListModal");
/** The picker, adding the place at once and closing. */
const modalSpy = spyOn(listModal, "AddToTierListModal").mockImplementation(
  ((props: { open: boolean; onClose: () => void }) =>
    props.open ? (
      <button
        type="button"
        onClick={() => {
          api.listed = true;
          props.onClose();
        }}
      >
        Picker add
      </button>
    ) : null) as never,
);
after(() => {
  notifySpy.mockRestore();
  modalSpy.mockRestore();
});

const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange, cacheExchange } = await import("urql");
const { AppRouterContext } =
  await import("next/dist/shared/lib/app-router-context.shared-runtime");
const { handleAppKey } = await import("@/components/app/overlays/app-keys");
const { resetLayers } = await import("@/components/app/overlays/layers");
const { PlaceDetails } = await import("./PlaceDetails");

const api = {
  listed: false,
  owner: "me",
  closed: false,
  wantToTry: false,
  photos: [] as { id: string; url: string; mine: boolean }[],
  calls: [] as { name: string; variables: Record<string, unknown> }[],
};

const edges = (nodes: readonly unknown[]) => ({
  __typename: "Connection",
  totalCount: nodes.length,
  pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
  edges: nodes.map((node) => ({ __typename: "Edge", node })),
});

const answers: Record<string, () => unknown> = {
  MapPlaceDetails: () => ({
    place: {
      __typename: "Place",
      id: "p1",
      name: "Larkspur Wine Room",
      primaryCategory: "wine_bar",
      categories: ["wine_bar"],
      location: { __typename: "LngLat", lng: -89.4, lat: 43 },
      reviewStatus: "APPROVED",
      suggestedCategories: [],
      myInteraction: {
        __typename: "PlaceInteraction",
        isFavorite: false,
        isVisited: false,
        wantToTry: api.wantToTry,
        wantToVisit: api.wantToTry,
      },
      enrichment: api.closed
        ? {
            __typename: "PlaceEnrichment",
            googlePlaceId: "g1",
            googleTypes: [],
            attributions: [],
            googleBusinessStatus: "CLOSED_PERMANENTLY",
          }
        : null,
      userPhotos: edges(
        api.photos.map((photo) => ({
          __typename: "PlaceUserPhoto",
          fileId: photo.id,
          ...photo,
        })),
      ),
      photos: edges([]),
      menuItems: edges([]),
      tierListEntries: edges(
        api.listed
          ? [
              {
                __typename: "TierListItem",
                id: "e1",
                band: 4,
                tierList: {
                  __typename: "TierList",
                  id: "l1",
                  name: "Wine bars",
                },
              },
            ]
          : [],
      ),
    },
  }),
  PlaceListOwners: () => ({
    me: { __typename: "User", id: "me" },
    place: {
      __typename: "Place",
      id: "p1",
      tierListEntries: edges(
        api.listed
          ? [
              {
                __typename: "TierListItem",
                id: "e1",
                tierList: {
                  __typename: "TierList",
                  id: "l1",
                  createdById: api.owner,
                },
              },
            ]
          : [],
      ),
    },
  }),
  PlaceCard: () => ({
    placeCard: {
      __typename: "PlaceCard",
      id: "p1",
      myBand: api.listed ? 4 : null,
      yourRank: api.listed
        ? {
            __typename: "PlaceCardRank",
            rank: 3,
            of: 7,
            listId: "l1",
            listName: "Wine bars",
          }
        : null,
    },
    place: null,
  }),
  RemoveItemFromTierList: () => {
    api.listed = false;
    return {
      removeTierListItem: {
        __typename: "RemovedTierListItem",
        id: "e1",
        seq: 9,
      },
    };
  },
  UndoTierListEdit: () => {
    api.listed = true;
    return {
      undoTierListEdit: {
        __typename: "TierListHistoryStep",
        applied: { __typename: "TierListRecordedEdit", seq: 9 },
        history: { __typename: "TierListEditHistory" },
      },
    };
  },
};

const answer = (async (_url: unknown, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body)) as {
    operationName: string;
    variables: Record<string, unknown>;
  };
  api.calls.push({ name: body.operationName, variables: body.variables });
  return new Response(
    JSON.stringify({ data: answers[body.operationName]?.() ?? {} }),
    { headers: { "content-type": "application/json" } },
  );
}) as typeof fetch;

const router = {
  push: () => {},
  replace: () => {},
  back: () => {},
  forward: () => {},
  refresh: () => {},
  prefetch: () => {},
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (found: () => unknown, what: string, limitMs = 4_000) => {
  const deadline = Date.now() + limitMs;
  while (!found()) {
    if (Date.now() > deadline) {
      assert.fail(`${what}: ${document.body.textContent}`);
    }
    await wait(10);
  }
};
const text = () => document.body.textContent ?? "";
const called = (name: string) => api.calls.filter((c) => c.name === name);
const button = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("button, [role=menuitem]")].find(
    (b) =>
      b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
  );
const press = (name: string) => {
  const found = button(name);
  assert.ok(found, `${name} is there: ${text()}`);
  found.click();
};
const key = (pressed: string) =>
  handleAppKey(
    {
      key: pressed,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      target: document.body,
    } as never,
    {
      navigate: () => {},
      openKeys: () => {},
      focusSearch: () => false,
    } as never,
    { armed: false },
  );

let root: ReturnType<typeof createRoot>;
const open = async (
  props: { variant?: "pane"; onRankChanged?: () => void } = {},
) => {
  const client = new Client({
    url: "http://test.invalid/graphql",
    preferGetMethod: false,
    exchanges: [cacheExchange, fetchExchange],
    fetch: answer,
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  root.render(
    <AppRouterContext.Provider value={router as never}>
      <Provider value={client}>
        <PlaceDetails placeId="p1" {...props} />
      </Provider>
    </AppRouterContext.Provider>,
  );
  await waitFor(() => button("Visited"), "the place");
};

beforeEach(() => {
  resetLayers();
  turned.clear();
  width = 390;
  toasts = [];
  Object.assign(api, {
    listed: false,
    owner: "me",
    closed: false,
    wantToTry: false,
    photos: [],
    calls: [],
  });
});
afterEach(async () => {
  root.unmount();
  await wait(20);
  document.body.innerHTML = "";
});

/** Remove, by the control the band sheet and the More menu share. */
const removeFromList = async () => {
  document.querySelector<HTMLElement>('[aria-label^="Your rank,"]')?.click();
  await waitFor(
    () => document.querySelector('[data-slot="band-sheet-remove"]'),
    "the band sheet",
  );
  document
    .querySelector<HTMLElement>('[data-slot="band-sheet-remove"]')
    ?.click();
};

test("MAP-4: a place just put on a list shows its rank and the list", async () => {
  let mapRead = 0;
  await open({ onRankChanged: () => (mapRead += 1) });
  await waitFor(() => button("Add to a list"), "Add to a list");
  assert.doesNotMatch(text(), /#3/);
  press("Add to a list");
  await waitFor(() => button("Picker add"), "the picker");
  press("Picker add");
  await waitFor(() => /#3/.test(text()), "the new rank");
  await waitFor(() => /On your lists/.test(text()), "the list");
  assert.equal(mapRead, 1, "the map around the pane reads again too");
});

test("MAP-34, MAP-4: removal happens at once, and Undo takes back that edit", async () => {
  api.listed = true;
  await open();
  await waitFor(() => /#3/.test(text()), "the rank");
  await removeFromList();
  await waitFor(() => called("RemoveItemFromTierList").length, "the removal");
  assert.equal(document.querySelector('[role="alertdialog"]'), null);
  await waitFor(() => !/#3/.test(text()), "no rank");
  assert.doesNotMatch(text(), /On your lists/);
  const toast = toasts.at(-1);
  assert.equal(toast?.message, "Removed from Wine bars");
  toast?.undo?.();
  await waitFor(() => /#3/.test(text()), "the rank back");
  assert.deepEqual(called("UndoTierListEdit")[0]?.variables, {
    tierListId: "l1",
    expectedSeq: 9,
  });
});

test("MAP-34: an entry on someone else's list offers no removal", async () => {
  api.listed = true;
  api.owner = "someone-else";
  await open();
  await waitFor(() => called("PlaceListOwners").length > 0, "the owners read");
  await wait(50);
  assert.equal(
    document.querySelector('button[aria-label^="Your rank,"]'),
    null,
  );
  assert.equal(called("RemoveItemFromTierList").length, 0);
});

test("MAP-3: closed for good is said on its own line, with no Directions", async () => {
  api.closed = true;
  await open();
  assert.equal(
    document.querySelector('[data-slot="place-closed"]')?.textContent,
    "Permanently closed",
  );
  assert.equal(document.querySelector('[data-place-key="d"]'), null);
});

test("MAP-18: a closed place can come off Want to try, not go on it", async () => {
  api.closed = true;
  api.wantToTry = true;
  await open();
  const want = () => document.querySelector('[data-place-key="w"]');
  assert.equal(want()?.getAttribute("aria-pressed"), "true");
  assert.equal(want()?.getAttribute("aria-disabled"), null);
  root.unmount();
  document.body.innerHTML = "";
  api.wantToTry = false;
  await open();
  assert.equal(want()?.getAttribute("aria-disabled"), "true");
  const why = document.getElementById("place-closed-why");
  assert.match(why?.textContent ?? "", /can’t go on Want to try/);
  assert.doesNotMatch(why?.className ?? "", /sr-only/);
});

test("MAP-19: the wide page's map strip hides its blank well, not the pin", async () => {
  width = 1440;
  await open();
  const well = document.querySelector('[data-slot="place-hero"] > *');
  assert.match(
    well?.className ?? "",
    /\[&>div:first-child>div\[aria-hidden\]:not\(\[data-slot\]\)\]:hidden/,
  );
  assert.ok(document.querySelector('[data-slot="place-hero-glyph"]'));
});

test("MAP-23: every photo is on the page, and a tap opens it whole", async () => {
  api.photos = [
    { id: "f1", url: "http://localhost/new.jpg", mine: true },
    { id: "f2", url: "http://localhost/old.jpg", mine: true },
  ];
  await open();
  press("Open photo 2 of 2");
  await waitFor(
    () => document.querySelector('[data-slot="photo-viewer"]'),
    "the viewer",
  );
  assert.match(
    document.querySelector('[data-slot="photo-viewer"] img')?.outerHTML ?? "",
    /old\.jpg/,
  );
  assert.ok(document.querySelector('[aria-label^="Open the photo of"]'));
});

test("MAP-23: one photo needs no strip", async () => {
  api.photos = [{ id: "f1", url: "http://localhost/new.jpg", mine: true }];
  await open();
  assert.equal(document.querySelector('[data-slot="place-photo-strip"]'), null);
});

for (const variant of [undefined, "pane"] as const) {
  test(`DESK-19: the place's keys act on it (${variant ?? "page"})`, async () => {
    width = 1440;
    await open({ variant });
    const pressed: string[] = [];
    document.body.addEventListener("click", (event) => {
      const target = (event.target as HTMLElement).closest("[data-place-key]");
      if (target) pressed.push(target.getAttribute("data-place-key") ?? "");
      event.preventDefault();
    });
    for (const name of ["d", "v", "w", "h"]) {
      assert.equal(key(name), true, `${name} is taken`);
    }
    assert.deepEqual(pressed, ["d", "v", "w", "h"]);
    assert.equal(key("e"), false, "a shared place has no Edit");
    assert.equal(key("r"), true);
    await waitFor(() => button("Picker add"), "the picker");
  });
}

test("DESK-19: a phone has no keys", async () => {
  await open();
  assert.equal(key("v"), false);
});

test("VQ-5: Add to a list stays open, with what it holds, as the phone turns", async () => {
  await open();
  await waitFor(() => button("Add to a list"), "Add to a list");
  press("Add to a list");
  await waitFor(() => button("Picker add"), "the picker");
  const picker = button("Picker add");
  for (const [px, header] of [
    [932, true],
    [390, false],
  ] as const) {
    width = px;
    for (const tell of turned) tell();
    await waitFor(
      () =>
        (document.querySelector('[data-slot="place-column"]') !== null) ===
        header,
      `the page at ${px}`,
    );
    assert.equal(button("Picker add"), picker);
  }
});

test("R-481: offline, a phone's strip sits under the name, clear of the hero", async () => {
  await open();
  const slot = document.querySelector("[data-offline-slot]");
  const hero = document.querySelector('[data-slot="place-hero-block"]');
  assert.ok(slot, "the page places the strip itself");
  assert.equal(hero?.nextElementSibling, slot);
});

test("R-498: every line of the phone's ⋯ leads with its icon", async () => {
  api.listed = true;
  await open();
  await waitFor(() => /#3/.test(text()), "the rank");
  press("More for Larkspur Wine Room");
  await waitFor(() => button("Show on the map"), "the menu");
  for (const name of ["Add a photo", "Show on the map", "Remove from list"]) {
    const line = button(name);
    assert.equal(line?.firstElementChild?.tagName.toLowerCase(), "svg", name);
  }
});
