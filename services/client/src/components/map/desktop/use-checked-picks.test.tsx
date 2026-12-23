/**
 * R-552, LB48: a map that comes back with picks has every one as a stop,
 * also those outside its view, and drops a pick whose place is gone.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/map" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { MapDeskProvider, useMapDesk } = await import("./map-desk");
const { useCheckedPicks } = await import("./use-checked-picks");
type MapDesk = ReturnType<typeof useMapDesk>;

const kept = (id: string, name: string) => ({
  id,
  name,
  primary_category: "cafe",
  categories: ["cafe"],
  location: { coordinates: [-93.2, 44.9] as [number, number] },
});

let desk: MapDesk | null = null;
function DeskHost() {
  desk = useMapDesk();
  useCheckedPicks(desk);
  return null;
}
const stops = () => desk?.picks.map((id) => desk?.placeOf(id)?.name);

let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  root = createRoot(document.createElement("div"));
});
afterEach(() => act(async () => root.unmount()));

const open = async (answer: (id: string) => unknown) => {
  const client = new Client({
    url: "http://localhost/api/graphql",
    preferGetMethod: false,
    exchanges: [fetchExchange],
    fetch: (async (_url: unknown, init?: { body?: unknown }) => {
      const { variables } = JSON.parse(String(init?.body));
      const place = answer(variables.id);
      if (place === undefined) throw new TypeError("offline");
      return new Response(JSON.stringify({ data: { place } }), {
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch,
  });
  await act(async () => {
    root.render(
      <Provider value={client}>
        <MapDeskProvider
          initial={{
            picks: ["a", "b", "c"],
            places: [kept("a", "Alpha"), kept("b", "Beta")],
          }}
        >
          <DeskHost />
        </MapDeskProvider>
      </Provider>,
    );
  });
  await act(() => new Promise((r) => setTimeout(r, 30)));
};

test("each pick is a stop, by its name now; a deleted one is not counted", async () => {
  await open((id) =>
    id === "b"
      ? { __typename: "NotFoundError" }
      : {
          __typename: "Place",
          id,
          name: id === "a" ? "Alpha Café" : "Gamma",
          primaryCategory: "cafe",
          categories: ["cafe"],
          location: { lng: 1, lat: 2 },
        },
  );
  assert.deepEqual(desk?.picks, ["a", "c"]);
  assert.deepEqual(stops(), ["Alpha Café", "Gamma"]);
  assert.deepEqual(desk?.placeOf("c")?.location.coordinates, [1, 2]);
});

test("offline, the picks stand as they were kept", async () => {
  await open(() => undefined);
  assert.deepEqual(desk?.picks, ["a", "b", "c"]);
  assert.deepEqual(stops(), ["Alpha", "Beta", undefined]);
});
