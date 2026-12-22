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
const { placeIdFromPath, useWhere } = await import("./where");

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
