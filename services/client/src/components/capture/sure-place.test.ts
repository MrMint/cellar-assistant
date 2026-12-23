/** Check-in-from-add: when ＋ is sure which place you are at. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
mock.module("next/navigation", () => ({ usePathname: () => "/add" }));

type Fix = import("./sure-place").Fix;
let location: Fix | null = null;
let asked = 0;
mock.module("@/components/map/hooks/useGeolocation", () => ({
  useGeolocation: () => ({
    location,
    request: () => {
      asked += 1;
    },
    dismiss: () => {},
  }),
}));

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { PLACE_CATEGORY_TIERS } =
  await import("@cellar-assistant/contracts/place-categories");
const { NEW_PLACE_KINDS } = await import("./new-place");
const { cellarHere, FRESH_MS, sureFix, useSurePlace, waitsAt } =
  await import("./sure-place");
const { forgetWhere, rememberWherePick } = await import("./where");

const HERE = { lat: 43.0731, lng: -89.391 };
/** So many metres north of HERE. */
const north = (metres: number) => ({
  lat: HERE.lat + metres / 111_195,
  lng: HERE.lng,
});
type P = { id: string; at: number; mine?: boolean; kind?: string | null };
let places: P[] = [];
let cellarAt: number | null = null;

globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  const { query, variables } = JSON.parse(String(init?.body)) as {
    query: string;
    variables: { placeId?: string };
  };
  const found = places.find(({ id }) => id === variables.placeId);
  const data = /WhereCellars/.test(query)
    ? {
        me: { id: "me" },
        myCellars: {
          __typename: "CellarConnection",
          edges: [
            {
              node: {
                __typename: "Cellar",
                id: "c1",
                name: "Home",
                createdAt: "2026-01-01T00:00:00Z",
                createdById: "me",
                coOwnerIds: [],
                itemCount: 1,
                itemCounts: {
                  wine: 1,
                  beer: 0,
                  spirit: 0,
                  coffee: 0,
                  tea: 0,
                  sake: 0,
                },
                createdBy: { id: "me", displayName: "Me" },
                coOwners: { edges: [] },
                place:
                  cellarAt === null
                    ? null
                    : { id: "h", name: "Home", location: north(cellarAt) },
              },
            },
          ],
        },
      }
    : /WherePlacesHere/.test(query)
      ? {
          mapBrowse: {
            __typename: "MapEntryConnection",
            edges: places.map((place) => ({
              node: {
                __typename: "MapPlace",
                id: place.id,
                name: place.id,
                location: north(place.at),
              },
            })),
          },
        }
      : {
          me: { id: "me" },
          place:
            found === undefined
              ? { __typename: "NotFoundError", message: "none" }
              : {
                  __typename: "Place",
                  id: found.id,
                  createdById: null,
                  primaryCategory: found.kind ?? null,
                  myInteraction:
                    found.mine === false
                      ? null
                      : { __typename: "PlaceInteraction", id: "i" },
                },
        };
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const at = (extra: Partial<Fix> = {}): Fix => ({
  latitude: HERE.lat,
  longitude: HERE.lng,
  accuracy: 12,
  at: Date.now(),
  ...extra,
});

const sure = async (page?: { id: string; name: string }) => {
  let seen: ReturnType<typeof useSurePlace>;
  const Probe = () => {
    seen = useSurePlace(page === undefined ? {} : { page });
    return null;
  };
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    preferGetMethod: false,
  });
  const root = createRoot(document.createElement("div"));
  await act(async () => {
    root.render(
      createElement(Provider, { value: client }, createElement(Probe)),
    );
    await new Promise((r) => setTimeout(r, 40));
  });
  await act(async () => root.unmount());
  return seen;
};

afterEach(() => {
  location = null;
  places = [];
  cellarAt = null;
  asked = 0;
  forgetWhere();
});

describe("the kinds that wait (C6)", () => {
  test("where you drink, and nowhere else", () => {
    for (const { category, label } of NEW_PLACE_KINDS) {
      // The create sheet's own kinds: "Beer" files a taproom.
      assert.equal(waitsAt(category), label !== "Shop", label);
    }
    for (const kind of [
      ...["bar", "wine_bar", "beer_bar", "cocktail_bar", "pub", "gastropub"],
      ...["brewery", "winery", "cafe", "coffee_shop", "restaurant"],
      ...["italian_restaurant", "espresso_bar"],
    ]) {
      assert.equal(waitsAt(kind), true, kind);
    }
    for (const kind of PLACE_CATEGORY_TIERS.retail) {
      assert.equal(waitsAt(kind), false, kind);
    }
    assert.equal(waitsAt("BAR"), true);
    assert.equal(waitsAt("liquor_store"), false);
    assert.equal(waitsAt(null), false);
  });
});

describe("a position good enough (C3, C4)", () => {
  const opened = 1_000_000_000;
  test("no older than two minutes before ＋ opened", () => {
    assert.ok(sureFix(at({ at: opened - FRESH_MS }), opened));
    assert.equal(sureFix(at({ at: opened - FRESH_MS - 1 }), opened), null);
    assert.equal(sureFix(at({ at: undefined }), opened), null);
  });
  test("exact to 50 m, and it says how exact", () => {
    assert.ok(sureFix(at({ at: opened, accuracy: 50 }), opened));
    assert.equal(sureFix(at({ at: opened, accuracy: 51 }), opened), null);
    assert.equal(sureFix(at({ at: opened, accuracy: null }), opened), null);
  });
  test("a cellar within 25 m is home", () => {
    const place = { id: "h", name: "Home", location: north(24) };
    assert.equal(cellarHere(HERE, [{ place }]), true);
    assert.equal(
      cellarHere(HERE, [{ place: { ...place, location: north(26) } }]),
      false,
    );
    assert.equal(cellarHere(HERE, [{ place: null }]), false);
  });
});

describe("useSurePlace", () => {
  test("your bar, within 25 m: named, and it waits", async () => {
    location = at();
    places = [{ id: "bar", at: 20, kind: "bar" }];
    assert.deepEqual(await sure(), { id: "bar", name: "bar", waits: true });
  });

  test("a shop is named and doesn't wait", async () => {
    location = at();
    places = [{ id: "shop", at: 5, kind: "liquor_store" }];
    assert.deepEqual(await sure(), { id: "shop", name: "shop", waits: false });
  });

  test("not yours, or further off: no place", async () => {
    location = at();
    places = [
      { id: "theirs", at: 5, kind: "bar", mine: false },
      { id: "far", at: 40, kind: "bar" },
    ];
    assert.equal(await sure(), undefined);
  });

  test("a cellar as near: at home", async () => {
    location = at();
    places = [{ id: "bar", at: 5, kind: "bar" }];
    cellarAt = 10;
    assert.equal(await sure(), undefined);
  });

  test("Not at a place turns it off", async () => {
    location = at();
    places = [{ id: "bar", at: 5, kind: "bar" }];
    rememberWherePick({ kind: "none", at: Date.now() });
    assert.equal(await sure(), undefined);
  });

  test("picked by hand, or its own page: no position needed or asked for", async () => {
    places = [
      { id: "pub", at: 900, kind: "pub", mine: false },
      { id: "shop", at: 900, kind: "store" },
    ];
    rememberWherePick({
      kind: "place",
      id: "pub",
      name: "Pub",
      at: Date.now(),
    });
    assert.deepEqual(await sure(), { id: "pub", name: "Pub", waits: true });
    assert.deepEqual(await sure({ id: "shop", name: "Shop" }), {
      id: "shop",
      name: "Shop",
      waits: false,
    });
    assert.equal(asked, 0);
  });
});
