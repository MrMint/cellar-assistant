import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { LAST_CELLAR_KEY, WHERE_PICK_KEY } from "@/components/capture/where";
import { recentsKey } from "@/components/search/search-recents";
import { cachesToPurge, purgeUserCaches } from "./purge-caches";

/** Every cache name serwist's `defaultCache` and our own rules create. */
const VIEWER_SPECIFIC = [
  "pages",
  "pages-rsc",
  "pages-rsc-prefetch",
  "others",
  "apis",
  "next-image",
  "next-data",
  "static-data-assets",
  "cross-origin",
];
const SHARED = [
  "serwist-precache-v2-https://cellar.example/",
  "static-font-assets",
  "static-image-assets",
  "next-static-js-assets",
  "static-js-assets",
  "static-style-assets",
  "google-fonts-webfonts",
  "static-wasm",
  "map-tiles",
];

describe("cachesToPurge", () => {
  test("purges every cache that holds what one viewer saw", () => {
    assert.deepEqual(cachesToPurge(VIEWER_SPECIFIC), VIEWER_SPECIFIC);
  });

  test("keeps the precache and the static assets every viewer shares", () => {
    assert.deepEqual(cachesToPurge(SHARED), []);
  });

  test("purges a cache it has never heard of", () => {
    // The allowlist is of what to keep: a runtime rule added later is
    // purged until someone decides it is safe to share.
    assert.deepEqual(cachesToPurge(["some-new-cache"]), ["some-new-cache"]);
  });
});

describe("purgeUserCaches", () => {
  const fakeStorage = (names: string[]) => {
    const deleted: string[] = [];
    return {
      deleted,
      storage: {
        keys: async () => [...names],
        delete: async (name: string) => {
          deleted.push(name);
          return true;
        },
      },
    };
  };

  test("deletes only the viewer-specific caches", async () => {
    const { storage, deleted } = fakeStorage([...SHARED, ...VIEWER_SPECIFIC]);
    const result = await purgeUserCaches(storage);
    assert.deepEqual(result, VIEWER_SPECIFIC);
    assert.deepEqual([...deleted].sort(), [...VIEWER_SPECIFIC].sort());
  });

  test("is a no-op without CacheStorage (an insecure origin)", async () => {
    assert.deepEqual(await purgeUserCaches(undefined), []);
  });

  test("never throws: sign-out must not fail on a cache", async () => {
    const original = console.error;
    console.error = () => {};
    try {
      const result = await purgeUserCaches({
        keys: async () => {
          throw new Error("SecurityError");
        },
        delete: async () => true,
      });
      assert.deepEqual(result, []);
    } finally {
      console.error = original;
    }
  });
});

describe("where the purge runs", () => {
  // Wiring, read from source: effects do not run in this suite's server
  // renders, and there is no DOM to mount into.
  const source = (path: string) =>
    readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

  test("the signed-out pages purge on mount, so an expired or revoked session is covered too", () => {
    for (const path of [
      "../../components/auth/SignInApiClient.tsx",
      "../../components/auth/SignUpApiClient.tsx",
    ]) {
      assert.match(source(path), /usePurgeUserCachesOnMount\(\);/, path);
    }
  });

  test("an explicit sign-out purges before the server action, which may fail", () => {
    // Sign out moved from the old side bar's avatar menu to the Me hub (D1).
    const nav = source("../../components/user/SignOutButton.tsx");
    const purge = nav.indexOf("await purgeUserCaches();");
    const complete = nav.indexOf("await completeSignOut();");
    assert.ok(purge > 0 && complete > 0, "both calls present");
    assert.ok(purge < complete, "purge runs first");
  });
});

describe("what sign-out forgets in localStorage", () => {
  const withLocalStorage = async (
    seed: Record<string, string>,
    run: () => Promise<unknown>,
  ): Promise<Map<string, string>> => {
    const data = new Map(Object.entries(seed));
    const store = {
      get length() {
        return data.size;
      },
      key: (index: number) => [...data.keys()][index] ?? null,
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
      },
      removeItem: (key: string) => {
        data.delete(key);
      },
    };
    const previous = Object.getOwnPropertyDescriptor(
      globalThis,
      "localStorage",
    );
    Object.defineProperty(globalThis, "localStorage", {
      value: store,
      configurable: true,
    });
    try {
      await run();
    } finally {
      if (previous === undefined) {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      } else {
        Object.defineProperty(globalThis, "localStorage", previous);
      }
    }
    return data;
  };

  test("search's Recent, for every account (H5-55)", async () => {
    const left = await withLocalStorage(
      {
        [recentsKey("alice")]: "[]",
        [recentsKey("bob")]: "[]",
        "ca-theme": "dark",
      },
      () => purgeUserCaches(undefined),
    );
    assert.deepEqual([...left.keys()], ["ca-theme"]);
  });

  test("where the viewer was: the last cellar and the sheet's pick (C-6)", async () => {
    const left = await withLocalStorage(
      {
        [LAST_CELLAR_KEY]: "c1",
        [WHERE_PICK_KEY]: JSON.stringify({ kind: "cellar", id: "c1", at: 1 }),
      },
      () => purgeUserCaches(undefined),
    );
    assert.equal(left.size, 0);
  });
});
