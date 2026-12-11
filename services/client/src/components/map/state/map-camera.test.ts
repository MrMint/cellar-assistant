/** F-19 (W-P9): Back from a place opens the map where it was left. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { initialViewFor } from "../hooks/useMapInitialFlight";
import { parseCamera, serializeCamera } from "./map-camera";

const CHICAGO = {
  longitude: -87.62896,
  latitude: 41.89209,
  zoom: 15.68,
  bearing: 0,
  pitch: 0,
};

describe("map camera", () => {
  test("round-trips for the same map", () => {
    assert.deepEqual(parseCamera(serializeCamera(CHICAGO, ""), ""), CHICAGO);
  });

  test("a list's link never opens on the plain map's camera", () => {
    assert.equal(parseCamera(serializeCamera(CHICAGO, ""), "list-1"), null);
    assert.equal(parseCamera(serializeCamera(CHICAGO, "list-1"), ""), null);
  });

  test("nothing, junk or a bad camera is no camera", () => {
    assert.equal(parseCamera(null, ""), null);
    assert.equal(parseCamera("{", ""), null);
    assert.equal(parseCamera('{"key":"","longitude":1}', ""), null);
    assert.equal(
      parseCamera(serializeCamera({ ...CHICAGO, latitude: 200 }, ""), ""),
      null,
    );
  });
});

describe("initialViewFor", () => {
  test("a kept camera wins over you and the cached location", () => {
    assert.deepEqual(
      initialViewFor({
        restored: CHICAGO,
        userLocation: { latitude: 43, longitude: -89 },
        cachedLocation: { latitude: 44, longitude: -90 },
      }),
      CHICAGO,
    );
  });

  test("with none, the map opens on you as before", () => {
    assert.deepEqual(
      initialViewFor({
        restored: null,
        userLocation: { latitude: 43, longitude: -89 },
      }),
      { longitude: -89, latitude: 43, zoom: 15 },
    );
  });
});
