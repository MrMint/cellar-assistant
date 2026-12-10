/**
 * F-124 (H5C-mapbe-2, DSB-14): a place search that never answers ends in
 * the error frame after `SEARCH_TIMEOUT_MS` (mapa, 39b23c66). What this adds:
 * an answer that arrives late, after the timeout or after a newer search,
 * changes nothing.
 */
import { describe, expect, it } from "bun:test";
import type { Client } from "urql";
import { createActor, fromPromise } from "xstate";
import { SEARCH_TIMEOUT_MESSAGE, withTimeout } from "./core/map-places";
import { mapMachine } from "./state/mapMachine";
import type { Place } from "./types";

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: Error) => void;
};
const deferred = <T>(): Deferred<T> => {
  let resolve: (value: T) => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

const place = (id: string) => ({ id, name: `Place ${id}` }) as Place;
const answer = (ids: string[]) => ({
  places: ids.map(place),
  mapItems: [],
  semanticResults: [],
  searchedQuery: null,
  isSemanticSearch: true,
  geocodeResult: undefined,
});
type Answer = ReturnType<typeof answer>;

describe("a late search answer (F-124)", () => {
  it("after the timeout, the rejection stands", async () => {
    const late = deferred<string>();
    const raced = withTimeout(late.promise, 5);
    late.promise.catch(() => {});
    await expect(raced).rejects.toThrow(SEARCH_TIMEOUT_MESSAGE);
    late.resolve("too late");
    await expect(raced).rejects.toThrow(SEARCH_TIMEOUT_MESSAGE);
  });

  it("the timeout's error reaches the map, and a later answer does not clear it", async () => {
    const asked: Deferred<Answer>[] = [];
    const machine = mapMachine.provide({
      actors: {
        fetchPlaces: fromPromise(async () => {
          const d = deferred<Answer>();
          asked.push(d);
          return withTimeout(d.promise, 5);
        }),
      },
    });
    const actor = createActor(machine, {
      input: { userId: "u1", client: {} as Client },
    }).start();
    actor.send({ type: "INITIALIZE" });
    actor.send({
      type: "SET_BOUNDS",
      bounds: { north: 1, south: 0, east: 1, west: 0 },
    });
    await tick();
    asked.at(-1)?.resolve(answer(["view"]));
    await tick();
    actor.send({ type: "PERFORM_SEMANTIC_SEARCH", query: "ramen" });
    await new Promise((r) => setTimeout(r, 20));
    expect(actor.getSnapshot().context.placesError).toBe(
      SEARCH_TIMEOUT_MESSAGE,
    );
    asked.at(-1)?.resolve(answer(["late"]));
    await tick();
    const { context } = actor.getSnapshot();
    expect(context.placesError).toBe(SEARCH_TIMEOUT_MESSAGE);
    expect(context.places.map((p) => p.id)).not.toContain("late");
    actor.stop();
  });

  it("a superseded search's answer never overwrites the newer one's", async () => {
    const asked: Deferred<Answer>[] = [];
    const machine = mapMachine.provide({
      actors: {
        fetchPlaces: fromPromise(async () => {
          const d = deferred<Answer>();
          asked.push(d);
          return d.promise;
        }),
      },
    });
    const actor = createActor(machine, {
      input: { userId: "u1", client: {} as Client },
    }).start();
    actor.send({ type: "INITIALIZE" });
    actor.send({
      type: "SET_BOUNDS",
      bounds: { north: 1, south: 0, east: 1, west: 0 },
    });
    await tick();
    asked.at(-1)?.resolve(answer(["view"]));
    await tick();
    actor.send({ type: "PERFORM_SEMANTIC_SEARCH", query: "ramen" });
    await tick();
    const ramen = asked.at(-1);
    actor.send({ type: "PERFORM_SEMANTIC_SEARCH", query: "sushi" });
    await tick();
    const sushi = asked.at(-1);
    expect(sushi).not.toBe(ramen);
    sushi?.resolve(answer(["sushi-1"]));
    await tick();
    ramen?.resolve(answer(["ramen-1"]));
    await tick();
    const { context } = actor.getSnapshot();
    expect(context.places.map((p) => p.id)).toEqual(["sushi-1"]);
    expect(context.placesError).toBeNull();
    actor.stop();
  });
});
