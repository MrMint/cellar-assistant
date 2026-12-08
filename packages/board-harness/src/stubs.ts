// The browser stubs behind the setup verbs `camera`, `geolocation` and `ai` (phase 5A, LEDGER
// § Harness gaps), and the fixture clock (MC-clock, L20).
//
//   camera denied        getUserMedia rejects NotAllowedError; permissions say "denied"
//   camera notfound      getUserMedia rejects NotFoundError; no video input is listed
//   camera notreadable   getUserMedia rejects NotReadableError (another app holds the camera)
//   camera fake          getUserMedia resolves a canvas stream (a grey frame with a bottle shape)
//   geolocation deny     getCurrentPosition / watchPosition fail PERMISSION_DENIED; permissions "denied"
//   ai off               every `aiCapabilities` flag the API answers is false (the app's AI-off state)
//   api hold             every GraphQL query the page sends waits unanswered: its loading state
//   api fail             every GraphQL query the page sends answers 503: its error state
//   network offline      the browser goes offline where it stands (no reload): its offline state
//
// Each runs before the page's own scripts (an init script, or a route on /api/graphql), so the
// verb reloads the page it stands on: the app reads these at mount.
import type { BrowserContext, Page, Route } from "playwright";
import { GRAPHQL_PATH, isMutation } from "./lib.ts";

export const CAMERA_MODES = [
  "denied",
  "notfound",
  "notreadable",
  "fake",
] as const;
export type CameraMode = (typeof CAMERA_MODES)[number];

/** The DOMException name getUserMedia rejects with, per mode; null for the fake stream. */
export const CAMERA_ERRORS: Record<CameraMode, string | null> = {
  denied: "NotAllowedError",
  notfound: "NotFoundError",
  notreadable: "NotReadableError",
  fake: null,
};

/**
 * Runs in the page, before its scripts (serialised by addInitScript: no closure over this
 * module). Replaces navigator.mediaDevices' getUserMedia and enumerateDevices, and answers
 * permissions.query({ name: "camera" }).
 */
export function cameraStub(arg: { mode: string; error: string | null }): void {
  const nav = navigator as Navigator & {
    mediaDevices?: MediaDevices;
  };
  let devices = nav.mediaDevices;
  if (devices === undefined) {
    devices = {} as MediaDevices;
    Object.defineProperty(nav, "mediaDevices", {
      value: devices,
      configurable: true,
    });
  }
  const input = {
    kind: "videoinput",
    deviceId: "board-shot-camera",
    groupId: "board-shot",
    label: arg.mode === "denied" ? "" : "Board camera",
    toJSON() {
      return this;
    },
  };
  devices.enumerateDevices = async () =>
    (arg.mode === "notfound" ? [] : [input]) as MediaDeviceInfo[];
  devices.getUserMedia = async () => {
    if (arg.error !== null)
      throw new DOMException(`board-shot camera: ${arg.mode}`, arg.error);
    const canvas = document.createElement("canvas");
    canvas.width = 720;
    canvas.height = 1280;
    const ctx = canvas.getContext("2d");
    const paint = () => {
      if (ctx === null) return;
      ctx.fillStyle = "#3a3a3a";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#222";
      ctx.fillRect(300, 300, 120, 700);
      ctx.fillRect(330, 180, 60, 140);
    };
    paint();
    const stream = (
      canvas as HTMLCanvasElement & { captureStream(fps?: number): MediaStream }
    ).captureStream(10);
    const timer = setInterval(paint, 100);
    for (const track of stream.getTracks()) {
      const stop = track.stop.bind(track);
      track.stop = () => {
        clearInterval(timer);
        stop();
      };
    }
    return stream;
  };
  const state =
    arg.mode === "denied"
      ? "denied"
      : arg.mode === "fake"
        ? "granted"
        : "prompt";
  const permissions = nav.permissions;
  if (permissions !== undefined) {
    const query = permissions.query.bind(permissions);
    permissions.query = async (d: PermissionDescriptor) =>
      (d.name as string) === "camera"
        ? ({
            name: "camera",
            state,
            onchange: null,
            addEventListener() {},
            removeEventListener() {},
            dispatchEvent: () => true,
          } as unknown as PermissionStatus)
        : query(d);
  }
}

/** Runs in the page: every position request fails as the person said no. */
export function geolocationDenyStub(): void {
  const denied = {
    code: 1,
    message: "User denied Geolocation",
    PERMISSION_DENIED: 1,
    POSITION_UNAVAILABLE: 2,
    TIMEOUT: 3,
  } as GeolocationPositionError;
  const geo = {
    getCurrentPosition(
      _ok: PositionCallback,
      fail?: PositionErrorCallback | null,
    ) {
      setTimeout(() => fail?.(denied), 0);
    },
    watchPosition(_ok: PositionCallback, fail?: PositionErrorCallback | null) {
      setTimeout(() => fail?.(denied), 0);
      return 1;
    },
    clearWatch() {},
  };
  Object.defineProperty(navigator, "geolocation", {
    value: geo,
    configurable: true,
  });
  const permissions = navigator.permissions;
  if (permissions !== undefined) {
    const query = permissions.query.bind(permissions);
    permissions.query = async (d: PermissionDescriptor) =>
      d.name === "geolocation"
        ? ({
            name: "geolocation",
            state: "denied",
            onchange: null,
            addEventListener() {},
            removeEventListener() {},
            dispatchEvent: () => true,
          } as unknown as PermissionStatus)
        : query(d);
  }
}

export async function stubCamera(page: Page, mode: CameraMode): Promise<void> {
  await page.addInitScript(cameraStub, { mode, error: CAMERA_ERRORS[mode] });
}

export async function stubGeolocationDeny(page: Page): Promise<void> {
  await page.addInitScript(geolocationDenyStub);
}

/** `json`'s `me.aiCapabilities` (or any `aiCapabilities` object in it) with every flag false. */
export function aiOffBody(json: unknown): unknown {
  const walk = (v: unknown, inCaps: boolean): unknown => {
    if (Array.isArray(v)) return v.map((x) => walk(x, inCaps));
    if (v === null || typeof v !== "object") {
      return inCaps && typeof v === "boolean" ? false : v;
    }
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v))
      out[k] = walk(x, inCaps || k === "aiCapabilities");
    return out;
  };
  return walk(json, false);
}

/** Every /api/graphql answer that carries `aiCapabilities` comes back with each flag false. */
export async function stubAiOff(page: Page): Promise<void> {
  await page.route(`**${GRAPHQL_PATH}*`, async (route: Route) => {
    const body = route.request().postData() ?? "";
    if (!body.includes("aiCapabilities")) return route.fallback();
    const res = await route.fetch();
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      return route.fulfill({ response: res });
    }
    return route.fulfill({ response: res, json: aiOffBody(json) });
  });
}

/* ── loading, error and offline (H5-19) ─────────────────────────────────────────────────── */

export const API_MODES = ["hold", "fail"] as const;
export type ApiMode = (typeof API_MODES)[number];

/** What `api fail` answers: a 503 with a GraphQL error body, as a gateway in trouble sends. */
export const API_FAIL_BODY = {
  errors: [{ message: "Service unavailable (board-shot api fail)" }],
};

/**
 * Every GraphQL query from the page after this either waits for ever (`hold`: the page's loading
 * state) or answers 503 (`fail`: its error state). Mutations pass, so the stub never eats a write.
 * A page rendered on the server already holds its data, so only what the browser fetches shows it.
 */
export async function stubApi(page: Page, mode: ApiMode): Promise<void> {
  await page.route(`**${GRAPHQL_PATH}*`, async (route: Route) => {
    if (isMutation(route.request())) return route.fallback();
    if (mode === "hold") return; // never answered
    return route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify(API_FAIL_BODY),
    });
  });
}

/* ── the fixture clock (MC-clock) ──────────────────────────────────────────────────────── */

/** The boards' day (L13): what `fixtureClock` is when the manifest leaves it out. */
export const DEFAULT_FIXTURE_CLOCK = "2026-12-02T18:00:00";
/** The cookie the client's `lib/clock.ts` reads outside production. */
export const FIXTURE_NOW_COOKIE = "ca-fixture-now";

/**
 * Put `context` on the fixture day: the cookie for the app's `now()`, and the browser's own
 * `Date` frozen at that instant (timers still run, so motion and waits behave).
 */
export async function setFixtureClock(
  context: BrowserContext,
  base: string,
  at: string,
): Promise<void> {
  await context.addCookies([
    { name: FIXTURE_NOW_COOKIE, value: encodeURIComponent(at), url: base },
  ]);
  await context.clock.setFixedTime(at);
}
