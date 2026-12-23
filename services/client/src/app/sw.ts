import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { Serwist } from "serwist";
// Relative, not `@/`: serwist bundles this file with its own esbuild step.
import { OFFLINE_PATH } from "../lib/pwa/offline";
import { runtimeCaching } from "../lib/pwa/runtime-caching";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  // R-501: Chromium drops a `keepalive` save sent as the page goes to another
  // address if it has to pass the fetch listener, though no POST is answered
  // there. A `NetworkOnly` route still loses it when the worker is asleep.
  requestRules: { condition: { requestMethod: "POST" }, source: "network" },
  // Order matters — see `src/lib/pwa/runtime-caching.ts`.
  runtimeCaching,
  fallbacks: {
    entries: [
      {
        url: OFFLINE_PATH,
        matcher({ request }) {
          return request.destination === "document";
        },
      },
    ],
  },
});

serwist.addEventListeners();
