import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  backLenses,
  clampZoom,
  coverPointToFrame,
  focusAtConstraints,
  pinchZoom,
  readTrackControls,
  startZoom,
  withDevice,
  zoomLabel,
  zoomStops,
} from "./track-controls.ts";

const track = (caps: unknown) => ({
  getCapabilities: () => caps as MediaTrackCapabilities,
});

describe("readTrackControls — what the camera lets the page steer", () => {
  test("iOS WebKit: zoom and torch, no focus control", () => {
    const found = readTrackControls(
      track({ torch: true, zoom: { min: 1, max: 15, step: 0.1 } }),
    );
    assert.deepEqual(found, {
      torch: true,
      zoom: { min: 1, max: 15, step: 0.1 },
      focus: null,
    });
  });

  test("Chrome on Android: single-shot focus with points of interest", () => {
    const found = readTrackControls(
      track({
        zoom: { min: 1, max: 8, step: 0.1 },
        focusMode: ["manual", "single-shot", "continuous"],
        pointsOfInterest: true,
      }),
    );
    assert.equal(found.focus, "single-shot");
    assert.equal(found.torch, false);
  });

  test("Chrome reports pointsOfInterest in settings or supported constraints", () => {
    const caps = { focusMode: ["single-shot", "continuous"] };
    const viaSettings = readTrackControls({
      getCapabilities: () => caps as MediaTrackCapabilities,
      getSettings: () =>
        ({ pointsOfInterest: [] }) as unknown as MediaTrackSettings,
    });
    assert.equal(viaSettings.focus, "single-shot");
    const viaSupported = readTrackControls(track(caps), {
      pointsOfInterest: true,
    });
    assert.equal(viaSupported.focus, "single-shot");
  });

  test("no single-shot: continuous re-aimed at the point", () => {
    const found = readTrackControls(
      track({ focusMode: ["manual", "continuous"], pointsOfInterest: {} }),
    );
    assert.equal(found.focus, "continuous");
  });

  test("manual alone is never used: it takes a distance, not a point", () => {
    const found = readTrackControls(
      track({ focusMode: ["manual"], pointsOfInterest: {} }),
    );
    assert.equal(found.focus, null);
  });

  test("a focus mode without points of interest can't be aimed: no tap focus", () => {
    const found = readTrackControls(
      track({ focusMode: ["manual", "single-shot", "continuous"] }),
    );
    assert.equal(found.focus, null);
  });

  test("no focus modes at all: no tap focus", () => {
    const found = readTrackControls(track({ pointsOfInterest: true }));
    assert.equal(found.focus, null);
  });

  test("a zoom with no span, or no numbers, is no zoom", () => {
    assert.equal(
      readTrackControls(track({ zoom: { min: 1, max: 1 } })).zoom,
      null,
    );
    assert.equal(readTrackControls(track({ zoom: {} })).zoom, null);
  });

  test("no getCapabilities (Firefox), a throwing one, or no track: nothing", () => {
    const none = { torch: false, zoom: null, focus: null };
    assert.deepEqual(readTrackControls({} as never), none);
    assert.deepEqual(
      readTrackControls({
        getCapabilities: () => {
          throw new Error("not supported");
        },
      }),
      none,
    );
    assert.deepEqual(readTrackControls(undefined), none);
  });
});

describe("zoom arithmetic", () => {
  const range = { min: 1, max: 10, step: 0.1 };

  test("starts at 2× where the range covers it, else at the minimum", () => {
    assert.equal(startZoom(range), 2);
    assert.equal(startZoom({ min: 1, max: 1.5, step: 0 }), 1);
    assert.equal(startZoom({ min: 2.5, max: 10, step: 0 }), 2.5);
  });

  test("the chip stops are the minimum and 2× (or the max below it)", () => {
    assert.deepEqual(zoomStops(range), [1, 2]);
    assert.deepEqual(zoomStops({ min: 1, max: 1.5, step: 0 }), [1, 1.5]);
  });

  test("clamped to the range and snapped to its step", () => {
    assert.equal(clampZoom(0.2, range), 1);
    assert.equal(clampZoom(42, range), 10);
    assert.equal(clampZoom(2.04, range), 2);
    assert.equal(clampZoom(2.06, range), 2.1);
  });

  test("a pinch scales the zoom it started at by the spread", () => {
    assert.equal(pinchZoom(2, 100, 200, range), 4);
    assert.equal(pinchZoom(2, 100, 25, range), 1);
    assert.equal(pinchZoom(2, 0, 50, range), 2);
  });

  test("labels", () => {
    assert.equal(zoomLabel(1), "1×");
    assert.equal(zoomLabel(2), "2×");
    assert.equal(zoomLabel(1.46), "1.5×");
  });
});

describe("tap to focus", () => {
  test("the focus constraint aims at the point, clamped to the frame", () => {
    assert.deepEqual(focusAtConstraints("single-shot", 0.25, 1.4), {
      focusMode: "single-shot",
      pointsOfInterest: [{ x: 0.25, y: 1 }],
    });
  });

  test("a tap on a covered video maps through the crop", () => {
    // A 3:4 box showing a 16:9 frame: the frame overflows left and right.
    const box = { width: 300, height: 400 };
    const frame = { width: 1600, height: 900 };
    assert.deepEqual(coverPointToFrame(150, 200, box, frame), {
      x: 0.5,
      y: 0.5,
    });
    // The box's left edge is well inside the frame.
    const left = coverPointToFrame(0, 200, box, frame);
    // 1600×900 at ×4/9 shows 711 px wide, 205.5 px cropped from each side.
    assert.ok(Math.abs(left.x - 205.5 / 711.1) < 0.001, String(left.x));
    assert.equal(left.y, 0.5);
  });
});

describe("back lenses (iOS lists each one)", () => {
  const cam = (deviceId: string, label: string) => ({
    deviceId,
    kind: "videoinput" as MediaDeviceKind,
    label,
  });

  test("an iPhone Pro: ultra wide, wide, telephoto, in that order", () => {
    const lenses = backLenses([
      cam("f", "Front Camera"),
      cam("t", "Back Telephoto Camera"),
      cam("tri", "Back Triple Camera"),
      cam("d", "Back Dual Wide Camera"),
      cam("w", "Back Camera"),
      cam("u", "Back Ultra Wide Camera"),
      { deviceId: "m", kind: "audioinput" as MediaDeviceKind, label: "Mic" },
    ]);
    assert.deepEqual(lenses, [
      { deviceId: "u", kind: "ultra-wide" },
      { deviceId: "w", kind: "wide" },
      { deviceId: "t", kind: "telephoto" },
    ]);
  });

  test("Android's labels name no lens, and one lens is no choice", () => {
    assert.deepEqual(
      backLenses([
        cam("0", "camera2 0, facing back"),
        cam("2", "camera2 2, facing back"),
      ]),
      [],
    );
    assert.deepEqual(backLenses([cam("w", "Back Camera")]), []);
    // Before permission the labels are empty.
    assert.deepEqual(backLenses([cam("a", ""), cam("b", "")]), []);
  });

  test("a chosen lens is asked for by id, in place of the facing", () => {
    const base = {
      video: { width: { ideal: 1920 }, facingMode: { ideal: "environment" } },
    };
    assert.equal(withDevice(base, undefined), base);
    assert.deepEqual(withDevice(base, "t"), {
      video: { width: { ideal: 1920 }, deviceId: { exact: "t" } },
    });
  });
});
