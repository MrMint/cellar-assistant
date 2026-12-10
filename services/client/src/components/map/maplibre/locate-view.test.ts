import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { LOCATE_ZOOM, locateCamera } from "./locate-view";

const read = (rel: string) => readFileSync(join(import.meta.dir, rel), "utf8");

describe("Go to my location frames the neighbourhood (FR-19, F-229)", () => {
  test("the locate camera centres on the person at neighbourhood zoom", () => {
    assert.deepEqual(locateCamera({ latitude: 43.07, longitude: -89.38 }), {
      center: [-89.38, 43.07],
      zoom: 14,
      duration: 600,
    });
    assert.ok(LOCATE_ZOOM <= 14, "street zoom (15+) hides the in-view list");
  });

  test("the button and the first fix both use it, not a street zoom", () => {
    const renderer = read("MapLibreRenderer.tsx");
    const handler = renderer.slice(
      renderer.indexOf("const handleLocationClick"),
      renderer.indexOf("}, [userLocation, geolocation, mapActions]);"),
    );
    assert.match(handler, /locateCamera\(/);
    assert.doesNotMatch(handler, /zoom: 1[5-8]/);
    const flight = read("../hooks/useMapInitialFlight.ts");
    assert.match(flight, /locateCamera\(/);
    assert.doesNotMatch(flight, /zoom: 1[5-8],/);
  });
});
