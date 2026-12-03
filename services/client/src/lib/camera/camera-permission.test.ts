import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  CAMERA_SEEN_KEY,
  type FlagStorage,
  queryCameraPermission,
  rememberCameraSeen,
  shouldExplainCamera,
} from "./camera-permission.ts";

const memory = (): FlagStorage & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
};
const throwing: FlagStorage = {
  getItem: () => {
    throw new Error("private mode");
  },
  setItem: () => {
    throw new Error("private mode");
  },
};

describe("queryCameraPermission", () => {
  test("passes the browser's answer through", async () => {
    for (const state of ["granted", "denied", "prompt"] as const) {
      assert.equal(
        await queryCameraPermission({ query: async () => ({ state }) }),
        state,
      );
    }
  });

  test("no API, a throw (Firefox) or a strange answer is unknown", async () => {
    assert.equal(await queryCameraPermission(undefined), "unknown");
    assert.equal(
      await queryCameraPermission({
        query: async () => {
          throw new TypeError("'camera' is not a valid PermissionName");
        },
      }),
      "unknown",
    );
    assert.equal(
      await queryCameraPermission({ query: async () => ({ state: "odd" }) }),
      "unknown",
    );
  });
});

describe("shouldExplainCamera", () => {
  test("first time, asked or unknown: explain", () => {
    assert.equal(shouldExplainCamera("prompt", memory()), true);
    assert.equal(shouldExplainCamera("unknown", memory()), true);
  });

  test("granted or refused: never explain", () => {
    assert.equal(shouldExplainCamera("granted", memory()), false);
    assert.equal(shouldExplainCamera("denied", memory()), false);
  });

  test("seen working here before: no explanation, even if asked again", () => {
    const storage = memory();
    rememberCameraSeen(storage);
    assert.equal(storage.map.get(CAMERA_SEEN_KEY), "1");
    assert.equal(shouldExplainCamera("prompt", storage), false);
    assert.equal(shouldExplainCamera("unknown", storage), false);
  });

  test("a storage that throws explains, and never throws", () => {
    assert.equal(shouldExplainCamera("prompt", throwing), true);
    assert.equal(shouldExplainCamera("prompt", null), true);
    rememberCameraSeen(throwing);
  });
});
