import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Client } from "urql";
import { createActor, fromPromise } from "xstate";
import { mapMachine } from "./mapMachine";

type FetchInput = { searchQuery: string; isSemanticSearch: boolean };

const start = (calls: FetchInput[]) =>
  createActor(
    mapMachine.provide({
      actors: {
        fetchPlaces: fromPromise(async ({ input }) => {
          calls.push(input as FetchInput);
          const { searchQuery } = input as FetchInput;
          return {
            places: [],
            semanticResults: [],
            searchedQuery: searchQuery,
          } as never;
        }),
      },
    }),
    { input: { userId: "u1", client: {} as Client } },
  ).start();

const bounds = { north: 1, south: 0, east: 1, west: 0 };

describe("a map search from the URL (F-179)", () => {
  test("/map?search=… searches for the URL's term once the map has loaded", () => {
    // The URL sync sends the term on mount, before the map's onLoad sends
    // its bounds and INITIALIZE. Only context took it, and later bounds
    // changes skip a fetch while a global search is on: no request at all.
    const calls: FetchInput[] = [];
    const actor = start(calls);
    // The renderer's order: the URL's term on mount, INITIALIZE on the
    // map's load, and its bounds a debounce later.
    actor.send({ type: "PERFORM_SEMANTIC_SEARCH", query: "ramen" });
    actor.send({ type: "INITIALIZE" });
    actor.send({ type: "SET_BOUNDS", bounds });
    assert.ok(actor.getSnapshot().matches({ idle: { data: "loading" } }));
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.searchQuery, "ramen");
    assert.equal(calls[0]?.isSemanticSearch, true);
    actor.stop();
  });

  test("once answered, moving the map does not search again", async () => {
    const calls: FetchInput[] = [];
    const actor = start(calls);
    actor.send({ type: "PERFORM_SEMANTIC_SEARCH", query: "ramen" });
    actor.send({ type: "INITIALIZE" });
    actor.send({ type: "SET_BOUNDS", bounds });
    await new Promise((resolve) => setTimeout(resolve, 0));
    actor.send({ type: "SET_BOUNDS", bounds: { ...bounds, north: 2 } });
    assert.equal(calls.length, 1);
    actor.stop();
  });

  test("with no term in the URL, loading the map fetches nothing by itself", () => {
    const calls: FetchInput[] = [];
    const actor = start(calls);
    actor.send({ type: "SET_BOUNDS", bounds });
    actor.send({ type: "INITIALIZE" });
    assert.equal(calls.length, 0);
    actor.stop();
  });
});
