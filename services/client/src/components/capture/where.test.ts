/** V1-9: ＋ on a place's page keeps that place. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

const PLACE = "0b0f4d2e-5a53-4c55-9d5c-0c7c2f0a1b11";
GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
let path = `/places/${PLACE}`;
mock.module("next/navigation", () => ({ usePathname: () => path }));

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const {
  captureHrefFor,
  forgetWhere,
  placeIdFromPath,
  rememberWherePick,
  useWhere,
} = await import("./where");
const { setGeolocationCookie } = await import("@/lib/geo-cookie/client");

let gone = false;
globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) =>
  new Response(
    JSON.stringify({
      data: /CapturePlaceName/.test(String(init?.body))
        ? {
            place: gone
              ? { __typename: "NotFoundError", message: "no such place" }
              : { __typename: "Place", id: PLACE, name: "Cork & Barrel" },
          }
        : {},
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  )) as typeof fetch;

const whereNow = async () => {
  let seen: ReturnType<typeof useWhere> | undefined;
  const Probe = () => {
    seen = useWhere();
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
    await new Promise((r) => setTimeout(r, 30));
  });
  await act(async () => root.unmount());
  return seen;
};

describe("the place of a place's page (V1-9)", () => {
  afterEach(() => {
    gone = false;
    path = `/places/${PLACE}`;
  });

  test("its route is where you are, by name", async () => {
    assert.deepEqual((await whereNow())?.place, {
      id: PLACE,
      name: "Cork & Barrel",
    });
  });

  test("LB13: ＋ says it was pressed on that place's page", async () => {
    const where = await whereNow();
    assert.equal(captureHrefFor(where ?? {}), `/add?place=${PLACE}&at=page`);
    rememberWherePick({ kind: "place", id: "p1", name: "P", at: Date.now() });
    path = "/";
    assert.equal(captureHrefFor((await whereNow()) ?? {}), "/add?place=p1");
    forgetWhere();
  });

  test("a place that isn't there, and other routes, are no place", async () => {
    gone = true;
    assert.equal((await whereNow())?.place, undefined);
    gone = false;
    path = "/places";
    assert.equal((await whereNow())?.place, undefined);
  });

  test("only an id is one", () => {
    assert.equal(placeIdFromPath(`/places/${PLACE}`), PLACE);
    assert.equal(placeIdFromPath(`/places/${PLACE}/menu`), PLACE);
    assert.equal(placeIdFromPath("/places/new"), undefined);
    assert.equal(placeIdFromPath("/places"), undefined);
    assert.equal(placeIdFromPath(null), undefined);
  });
});

describe("the cellar of a cellar's page (A1)", () => {
  afterEach(() => {
    path = `/places/${PLACE}`;
  });
  test("every bottle and Drink soon are no cellar", async () => {
    for (const page of ["all", "drink-soon", "add"]) {
      path = `/cellars/${page}`;
      assert.equal((await whereNow())?.cellarId, undefined, page);
    }
    path = "/cellars/c1/items";
    assert.equal((await whereNow())?.cellarId, "c1");
  });
});

describe("the live location moves where you are (VL-1)", () => {
  const OLD = { id: "p-old", name: "Old Bar", lat: 43, lng: -89 };
  const NEW = { id: "p-new", name: "New Bar", lat: 45, lng: -93 };
  const answer = (body: string) => {
    const { query, variables } = JSON.parse(body) as {
      query: string;
      variables: { bounds?: { south: number }; placeId?: string };
    };
    if (query.includes("WherePlacesHere")) {
      const at = (variables.bounds?.south ?? 0) > 44 ? NEW : OLD;
      return {
        mapBrowse: {
          __typename: "MapEntryConnection",
          edges: [
            {
              node: {
                __typename: "MapPlace",
                id: at.id,
                name: at.name,
                location: { __typename: "LngLat", lat: at.lat, lng: at.lng },
              },
            },
          ],
        },
      };
    }
    if (query.includes("WherePlaceMine")) {
      return {
        me: { __typename: "Me", id: "me" },
        place: {
          __typename: "Place",
          id: variables.placeId,
          createdById: "me",
          myInteraction: null,
        },
      };
    }
    return {};
  };
  let seen: ReturnType<typeof useWhere> | undefined;
  let root: ReturnType<typeof createRoot>;
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
  const open = async () => {
    path = "/";
    setGeolocationCookie(OLD.lat, OLD.lng);
    const Probe = () => {
      seen = useWhere();
      return null;
    };
    const client = new Client({
      url: "http://localhost/api/graphql",
      exchanges: [fetchExchange],
      preferGetMethod: false,
      fetch: (async (_url: unknown, init?: { body?: unknown }) =>
        new Response(JSON.stringify({ data: answer(String(init?.body)) }), {
          headers: { "content-type": "application/json" },
        })) as typeof fetch,
    });
    root = createRoot(document.createElement("div"));
    await act(async () =>
      root.render(
        createElement(Provider, { value: client }, createElement(Probe)),
      ),
    );
    await settle();
  };
  afterEach(async () => {
    await act(async () => root.unmount());
    localStorage.clear();
    path = `/places/${PLACE}`;
  });

  test("a rewritten cookie is heard: never the old place again", async () => {
    await open();
    assert.equal(seen?.place?.id, OLD.id);
    await act(async () => setGeolocationCookie(NEW.lat, NEW.lng));
    assert.notEqual(seen?.place?.id, OLD.id);
    await settle();
    assert.deepEqual(seen?.place, { id: NEW.id, name: NEW.name });
  });

  test("a few steps keep the place while it is read again", async () => {
    await open();
    await act(async () => setGeolocationCookie(OLD.lat + 0.0003, OLD.lng));
    assert.equal(seen?.place?.id, OLD.id);
  });

  test("a place the person picked still wins (H5-81)", async () => {
    await open();
    await act(async () =>
      rememberWherePick({
        kind: "place",
        id: "p-pick",
        name: "Picked",
        at: Date.now(),
      }),
    );
    await act(async () => setGeolocationCookie(NEW.lat, NEW.lng));
    await settle();
    assert.equal(seen?.place?.id, "p-pick");
  });
});
