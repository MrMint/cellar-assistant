/**
 * `GET /api/edge-timing?n=5` — signed-in only. Times `n` sequential requests
 * (default 5, at most 10) from this function's region to the API origin's
 * `/healthz` and answers the durations in ms as a JSON array. Deployed, this
 * is the only way to measure the Vercel region → Cloudflare → origin leg.
 *
 * Reading the session cookie (`getOptionalServerUser`) is also what keeps
 * Cache Components from prerendering it; no segment config
 * (`lib/dev-checks/segment-config.test.ts`).
 */
import { graphqlApiUrl } from "@/lib/api/config";
import { getOptionalServerUser } from "@/utilities/auth-server";
import { countFrom, healthzUrl, timeSequential } from "./timing.ts";

const NO_STORE = { "cache-control": "no-store" };

export async function GET(request: Request): Promise<Response> {
  const user = await getOptionalServerUser();
  if (user === null) {
    return Response.json(
      { error: "sign in required" },
      { status: 401, headers: NO_STORE },
    );
  }
  const count = countFrom(new URL(request.url).searchParams.get("n"));
  const durations = await timeSequential(healthzUrl(graphqlApiUrl()), count);
  return Response.json(durations, { headers: NO_STORE });
}
