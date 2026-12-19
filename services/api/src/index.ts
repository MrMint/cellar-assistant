/**
 * The API process. **It runs on Bun: the source in dev, a compiled binary in
 * production.**
 *
 * `package.json`'s `start` is `bun src/index.ts`, which is what the dev lanes
 * run (the dev compose file and `dapr run`). The production image compiles
 * this file with `bun compile` (ahead of time, to machine code) and runs the
 * result as `/app/server` (`services/api/Dockerfile`). There is no Node lane
 * any more; `runtime.test.ts` fails if one comes back.
 *
 * Which one you actually got is `process.versions.bun`: a string under Bun,
 * `undefined` under Node. Do **not** read `process.versions.node` to decide —
 * Bun reports a synthetic Node version there. The `api.boot` event below
 * records the runtime for that reason.
 *
 * Three things this service is exposed to on Bun:
 *
 *   - **Bun auto-loads `.env`** from the working directory when it runs the
 *     source, so `services/api/.env` would be live configuration in dev. It
 *     does not exist and should not: a `DATABASE_URL` in it would stop this
 *     process booting via `assertNoDatabaseCredentials()`. A real environment
 *     variable still wins over the file. The compiled binary loads no `.env`
 *     at all (an AOT build's default); production passes its environment
 *     explicitly.
 *   - **`bun compile` inlines `process.env.NODE_ENV` as `"production"` in
 *     bundled dependencies,** whatever the run-time value. This file's own
 *     reads still see the real environment. Compare JIT against compiled only
 *     with `NODE_ENV=production` on both sides.
 *   - **`node:http` is an emulation, not the native server.** `createServer`
 *     (in `yoga.ts`) is Bun's Node-compat layer rather than `Bun.serve`. That
 *     keeps `/healthz` ahead of Yoga in one code path; Yoga's `req`/`res`
 *     adapter is the part that has to hold, and it does.
 */
import type { AddressInfo } from "node:net";
import {
  assertAuthIdentityCoherence,
  assertNoDatabaseCredentials,
  config,
} from "./config.ts";
import { buildApiContext } from "./context.ts";
import { reportBoot } from "./events.ts";
import { useQueryCostLimits } from "./limits.ts";
import { useRequestTiming } from "./request-timing.ts";
import { useTelemetry } from "./telemetry-plugin.ts";
import { createApiServer, createApiYoga } from "./yoga.ts";

assertNoDatabaseCredentials();
// E3 · iss/aud must equal services/actors' BETTER_AUTH_URL, or nothing verifies.
assertAuthIdentityCoherence();

const yoga = createApiYoga({
  context: ({ request }) => buildApiContext(request),
  plugins: [
    /**
     * Depth, breadth, complexity, model-spend and parser-token limits, every
     * one of them calibrated against the client's own documents. See
     * `limits.ts` — it carries the measurements and the headroom for each
     * number.
     */
    useQueryCostLimits(),
    /**
     * Unexpected errors and limit refusals, as events (`events.ts`). The
     * boot test in `telemetry-wiring.test.ts` runs this file and proves both
     * reach the collector.
     */
    useTelemetry(),
    useRequestTiming(),
  ],
});
// MC-tiles (L18): `/tiles/places/...` behind the same JWT check as `/graphql`.
const server = createApiServer(yoga, { context: buildApiContext });

/**
 * `process.versions.bun`, not `process.versions.node` — see the runtime note at
 * the top of this file. Reported on every boot so a log line from an A/B run
 * says which runtime produced it.
 */
const runtime = (): string => {
  const bun = process.versions.bun;
  return bun === undefined
    ? `node ${process.versions.node}`
    : `bun ${bun} (node-compat ${process.versions.node})`;
};

/** How many browser origins may call this directly. 0, the default, means none. */
const corsOriginCount = (): number => {
  if (config.cors === false) return 0;
  const { origin } = config.cors;
  if (Array.isArray(origin)) return origin.length;
  return origin === undefined ? 0 : 1;
};

server.listen(config.appPort, config.appHost, () => {
  // The bound port, not the configured one: `APP_PORT=0` asks for any free
  // port, which is how `telemetry-wiring.test.ts` boots this file.
  const { port } = server.address() as AddressInfo;
  reportBoot({
    url: `http://${config.appHost}:${port}/graphql`,
    runtime: runtime(),
    sidecar: `${config.daprHost}:${config.daprPort}`,
    jwksUrl: config.auth.jwksUrl,
    issuer: config.auth.issuer,
    graphiql: config.graphiql,
    corsOrigins: corsOriginCount(),
  });
});

const shutdown = (signal: string): void => {
  console.log(`[api] ${signal} received, stopping`);
  server.close(() => process.exit(0));
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
