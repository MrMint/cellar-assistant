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

const { act, Activity, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { PLACE_CATEGORY_TIERS } =
  await import("@cellar-assistant/contracts/place-categories");
const { NEW_PLACE_KINDS } = await import("./new-place");
const { cellarHere, FRESH_MS, sureFix, useSurePlace } =
  await import("./sure-place");
const { waitsAt } = await import("./waits-at");
const { forgetWhere, PICK_TTL_MS, rememberWherePick } = await import("./where");

const HERE = { lat: 43.0731, lng: -89.391 };
/** So many metres north of HERE. */
const north = (metres: number) => ({
  lat: HERE.lat + metres / 111_195,
  lng: HERE.lng,
});
type P = { id: string; at: number; mine?: boolean; kind?: string | null };
let places: P[] = [];
let cellarAt: number | null = null;
/** No answer comes back. */
let failing = false;
/** How long an answer takes, and how many places near were asked for. */
let slow = 0;
let reads = 0;

globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
  const { query, variables } = JSON.parse(String(init?.body)) as {
    query: string;
    variables: { placeId?: string };
  };
  if (/WherePlacesHere/.test(query)) reads += 1;
  if (failing) throw new TypeError("Failed to fetch");
  if (slow > 0) await new Promise((r) => setTimeout(r, slow));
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

/** ＋ kept on the page: moved, hidden and shown again. */
const kept = async () => {
  let seen: ReturnType<typeof useSurePlace>;
  const Probe = () => {
    seen = useSurePlace({});
    return null;
  };
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    preferGetMethod: false,
  });
  const root = createRoot(document.createElement("div"));
  const draw = (visible: boolean, wait = 40) =>
    act(async () => {
      root.render(
        createElement(
          Provider,
          { value: client },
          createElement(
            Activity,
            { mode: visible ? "visible" : "hidden" },
            createElement(Probe),
          ),
        ),
      );
      await new Promise((r) => setTimeout(r, wait));
    });
  await draw(true);
  return {
    seen: () => seen,
    draw,
    end: () => act(async () => root.unmount()),
  };
};

afterEach(() => {
  failing = false;
  slow = 0;
  reads = 0;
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

  test("R-377: a cellar picked by hand outweighs the guess", async () => {
    location = at();
    places = [{ id: "bar", at: 5, kind: "bar" }];
    rememberWherePick({ kind: "cellar", id: "c1", at: Date.now() });
    assert.equal(await sure(), undefined);
  });

  test("R-378: the pick's three hours are checked when ＋ is shown again", async () => {
    places = [{ id: "pub", at: 900, kind: "pub" }];
    const realNow = Date.now;
    rememberWherePick({ kind: "place", id: "pub", name: "Pub", at: realNow() });
    const plus = await kept();
    try {
      assert.equal(plus.seen()?.id, "pub");
      await plus.draw(false);
      Date.now = () => realNow() + PICK_TTL_MS + 1000;
      await plus.draw(true);
      assert.equal(plus.seen(), undefined);
    } finally {
      Date.now = realNow;
      await plus.end();
    }
  });

  test("R-379: a failed read is asked again back online, picked or guessed", async () => {
    failing = true;
    places = [{ id: "pub", at: 5, kind: "pub" }];
    rememberWherePick({
      kind: "place",
      id: "pub",
      name: "Pub",
      at: Date.now(),
    });
    const back = () =>
      act(async () => {
        failing = false;
        window.dispatchEvent(new Event("online"));
        await new Promise((r) => setTimeout(r, 60));
      });
    const picked = await kept();
    assert.deepEqual(picked.seen(), { id: "pub", name: "Pub", waits: false });
    await back();
    assert.deepEqual(picked.seen(), { id: "pub", name: "Pub", waits: true });
    await picked.end();

    forgetWhere();
    failing = true;
    location = at();
    const guessed = await kept();
    assert.equal(guessed.seen(), undefined);
    await back();
    assert.deepEqual(guessed.seen(), { id: "pub", name: "pub", waits: true });
    // Back online with a cellar as near after all: home.
    await guessed.end();
    failing = true;
    cellarAt = 3;
    const home = await kept();
    await back();
    assert.equal(home.seen(), undefined);
    await home.end();
  });

  test("R-380: fixes faster than the answer, on one spot, are one read", async () => {
    slow = 50;
    location = at();
    places = [{ id: "bar", at: 5, kind: "bar" }];
    const plus = await kept();
    for (let i = 0; i < 12; i += 1) {
      location = at({ latitude: north((i % 3) * 0.3).lat, accuracy: 10 + i });
      await plus.draw(true, 20);
    }
    assert.equal(plus.seen()?.id, "bar");
    assert.equal(reads, 1);
    // Walked away, it is dropped at once.
    location = at({ latitude: north(200).lat });
    await plus.draw(true, 5);
    assert.equal(plus.seen(), undefined);
    await plus.end();
  });
});
