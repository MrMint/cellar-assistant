/**
 * `src/proxy.ts`'s daily session check (`session-check.ts`), driven through
 * the real proxy function with the actor host played by a stubbed `fetch`.
 *
 * The contract: a page request with a session cookie and no
 * `cellar.session_checked` marker reads `/get-session` once, relays only the
 * session cookies better-auth re-issued, and sets the marker; the next
 * request carries the marker and costs nothing; and a get-session that fails
 * still serves the page. `services/actors/src/auth/proxy-session-check.test.ts`
 * runs the same check against the real better-auth.
 *
 * Lives under `src/lib/` rather than beside `src/proxy.ts` because the client
 * suite runs `src/lib/` and `src/utilities/` only (`package.json`), and a test
 * at `src/proxy.test.ts` would never run.
 */

import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { NextRequest } from "next/server";
import { proxy } from "../../proxy.ts";
import { authOrigin } from "./config.ts";
import { AUTH_BASE_PATH } from "./endpoints.ts";
import { PROXY_SECRET_HEADER } from "./proxy-secret.ts";
import {
  CHECKED_MAX_AGE_SECONDS,
  checkSession,
  RETRY_AFTER_FAILURE_SECONDS,
  SESSION_CHECKED_COOKIE,
} from "./session-check.ts";
import { API_TOKEN_COOKIE } from "./session-cookie.ts";

const GET_SESSION_URL = `${authOrigin()}${AUTH_BASE_PATH}/get-session`;
const SESSION = "better-auth.session_token=abc.def";
const SECRET = "proxy-secret-for-this-test-only-000000000000";
const REISSUED =
  "better-auth.session_token=abc.def; Max-Age=604800; Path=/; HttpOnly; SameSite=Lax";

const TOKEN_URL = `${authOrigin()}${AUTH_BASE_PATH}/token`;

type Call = { url: string; headers: Headers };

const realFetch = globalThis.fetch;
const savedSecret = process.env.AUTH_PROXY_SECRET;
/** Every call the actor host saw, the token exchange included. */
let allCalls: Call[] = [];
/** The get-session reads alone — what the daily check is about. */
let calls: Call[] = [];

/**
 * The actor host answers get-session with `answer()`, and the token exchange
 * with `token()` — by default the same as `answer()`, so a host that throws
 * or fails does so for both.
 */
const stubActorHost = (
  answer: () => Response | Promise<Response>,
  token: () => Response | Promise<Response> = answer,
) => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), headers: new Headers(init?.headers) };
    allCalls.push(call);
    if (call.url === TOKEN_URL) return token();
    calls.push(call);
    return answer();
  }) as typeof fetch;
};

beforeEach(() => {
  calls = [];
  allCalls = [];
  process.env.AUTH_PROXY_SECRET = SECRET;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  if (savedSecret === undefined) delete process.env.AUTH_PROXY_SECRET;
  else process.env.AUTH_PROXY_SECRET = savedSecret;
});

const page = (cookie: string | null, url = "http://localhost:3000/cellars") =>
  new NextRequest(url, { headers: cookie === null ? {} : { cookie } });

/** What a browser would send next: its old cookies plus whatever was set. */
const cookieJarAfter = (before: string, setCookies: string[]): string => {
  const jar = new Map(
    before.split("; ").map((pair) => {
      const at = pair.indexOf("=");
      return [pair.slice(0, at), pair.slice(at + 1)] as const;
    }),
  );
  for (const setCookie of setCookies) {
    const [pair = ""] = setCookie.split(";");
    const at = pair.indexOf("=");
    jar.set(pair.slice(0, at), pair.slice(at + 1));
  }
  return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
};

const markerOf = (setCookies: string[]) =>
  setCookies.find((c) => c.startsWith(`${SESSION_CHECKED_COOKIE}=`));

describe("the proxy's daily session check", () => {
  test("relays the refreshed cookie once, sets the marker, and the next request skips", async () => {
    stubActorHost(
      () => {
        const headers = new Headers({ "content-type": "application/json" });
        headers.append("set-cookie", REISSUED);
        // Not a session cookie: better-auth's, but not ours to relay here.
        headers.append(
          "set-cookie",
          "better-auth.state=xyz; Max-Age=600; Path=/; HttpOnly",
        );
        headers.append("set-cookie", "tracker=1; Path=/");
        return new Response(JSON.stringify({ session: {}, user: {} }), {
          status: 200,
          headers,
        });
      },
      // This test is about the daily check: no token to keep.
      () => new Response(null, { status: 503 }),
    );

    const cookie = `${SESSION}; analytics=zzz`;
    const first = await proxy(page(cookie));
    assert.equal(first.headers.get("location"), null, "not redirected");
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, GET_SESSION_URL);
    // Only better-auth's cookies go to the actor host, with the secret.
    assert.equal(calls[0]?.headers.get("cookie"), SESSION);
    assert.equal(calls[0]?.headers.get(PROXY_SECRET_HEADER), SECRET);

    const set = first.headers.getSetCookie();
    assert.ok(set.includes(REISSUED), "the re-issued cookie, verbatim");
    assert.ok(!set.some((c) => c.startsWith("better-auth.state=")));
    assert.ok(!set.some((c) => c.startsWith("tracker=")));
    const marker = markerOf(set) ?? "";
    assert.match(marker, new RegExp(`Max-Age=${CHECKED_MAX_AGE_SECONDS}\\b`));
    assert.match(marker, /HttpOnly/);
    assert.match(marker, /SameSite=Lax/);
    assert.match(marker, /Path=\//);
    assert.doesNotMatch(marker, /Secure/, "plain http: no Secure");
    assert.equal(first.headers.get("cache-control"), "no-store");

    const second = await proxy(page(cookieJarAfter(cookie, set)));
    assert.equal(calls.length, 1, "the marker skips the check");
    assert.deepEqual(
      second.headers
        .getSetCookie()
        .filter((c) => !c.startsWith(`${API_TOKEN_COOKIE}=`)),
      [],
    );
    assert.equal(second.headers.get("location"), null);
  });

  test("a get-session that throws still serves the page, and retries soon", async () => {
    stubActorHost(() => {
      throw new TypeError("fetch failed");
    });
    const response = await proxy(page(SESSION));
    assert.equal(calls.length, 1);
    assert.equal(response.headers.get("location"), null);
    assert.equal(response.headers.get("x-middleware-next"), "1");
    const set = response.headers.getSetCookie();
    assert.equal(set.length, 1, "no session cookie relayed");
    assert.match(
      markerOf(set) ?? "",
      new RegExp(`Max-Age=${RETRY_AFTER_FAILURE_SECONDS}\\b`),
    );
  });

  test("a 5xx still serves the page, and retries soon", async () => {
    stubActorHost(() => new Response("boom", { status: 503 }));
    const response = await proxy(page(SESSION));
    assert.equal(response.headers.get("x-middleware-next"), "1");
    assert.match(
      markerOf(response.headers.getSetCookie()) ?? "",
      new RegExp(`Max-Age=${RETRY_AFTER_FAILURE_SECONDS}\\b`),
    );
  });

  test("a hung actor host is abandoned, not waited on", async () => {
    const started = Date.now();
    const result = await checkSession({
      authOrigin: authOrigin(),
      cookieHeader: SESSION,
      secure: false,
      timeoutMs: 50,
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason),
          );
        }),
    });
    assert.ok(Date.now() - started < 1_000);
    assert.match(
      result.join("\n"),
      new RegExp(`Max-Age=${RETRY_AFTER_FAILURE_SECONDS}\\b`),
    );
  });

  test("a refused session is relayed (the clear) and counts as checked", async () => {
    const cleared = "better-auth.session_token=; Max-Age=0; Path=/; HttpOnly";
    stubActorHost(
      () =>
        new Response(null, { status: 401, headers: { "set-cookie": cleared } }),
    );
    const set = (await proxy(page(SESSION))).headers.getSetCookie();
    assert.ok(set.includes(cleared));
    assert.match(
      markerOf(set) ?? "",
      new RegExp(`Max-Age=${CHECKED_MAX_AGE_SECONDS}\\b`),
    );
  });

  test("the marker is Secure over https", async () => {
    stubActorHost(() => Response.json(null));
    const response = await proxy(
      page(SESSION, "https://cellar.example/cellars"),
    );
    assert.match(markerOf(response.headers.getSetCookie()) ?? "", /; Secure/);
  });

  test("no session cookie: redirected, never checked", async () => {
    stubActorHost(() => Response.json(null));
    const response = await proxy(page("analytics=zzz"));
    assert.equal(allCalls.length, 0);
    assert.match(response.headers.get("location") ?? "", /\/sign-in/);
  });

  test("static files and auth pages are never checked", async () => {
    stubActorHost(() => Response.json(null));
    for (const url of [
      "http://localhost:3000/manifest.json",
      "http://localhost:3000/_next/static/chunks/app.js",
      "http://localhost:3000/sign-in",
    ]) {
      const response = await proxy(page(SESSION, url));
      assert.deepEqual(response.headers.getSetCookie(), [], url);
    }
    assert.equal(allCalls.length, 0);
  });
});

/*
 * perf-1202 P5: the API token rides in `cellar.api_token`. The proxy keeps it
 * there and writes it into the request it forwards, so the render in hand —
 * `getApiToken()` for its GraphQL reads, `getViewerId()` for its gate — asks
 * the actor host nothing. The render is driven for real, with `next/headers`
 * answering the headers the proxy forwarded and the actor host's key set a
 * fresh Ed25519 pair, so `getViewerId()` really verifies.
 */
describe("the API token cookie", () => {
  let currentHeaders = new Headers();
  mock.module("next/headers", () => ({
    headers: async () => currentHeaders,
  }));

  const JWKS_URL = `${authOrigin()}${AUTH_BASE_PATH}/jwks`;
  const keys = generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true });
  const forgerKeys = generateKeyPair("EdDSA", {
    crv: "Ed25519",
    extractable: true,
  });
  const sign = async (sub: string, signer = keys, inSeconds = 900) =>
    new SignJWT({ role: "user" })
      .setProtectedHeader({ alg: "EdDSA", kid: "k1" })
      .setSubject(sub)
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + inSeconds)
      .sign((await signer).privateKey);

  /**
   * An actor host: `/token` mints a token for `sub` (or refuses, for
   * `null`), `/get-session` answers that same viewer, `/jwks` the key set.
   */
  const actorHostFor = (sub: () => string | null) =>
    stubActorHost(
      async () => {
        const id = sub();
        return id === null
          ? Response.json(null)
          : Response.json({
              session: { id: "s" },
              user: { id, email: `${id}@test.com`, name: id },
            });
      },
      async () => {
        const id = sub();
        return id === null
          ? new Response(null, { status: 401 })
          : Response.json({ token: await sign(id) });
      },
    );

  /** Every actor-host call but the key set, which is fetched once per process. */
  const authCalls = () =>
    allCalls.filter((call) => call.url !== JWKS_URL).map((call) => call.url);

  /** The headers the proxy forwarded to the render (`x-middleware-request-*`). */
  const forwardedHeaders = (response: Response): Headers => {
    const headers = new Headers();
    for (const [name, value] of response.headers) {
      const prefix = "x-middleware-request-";
      if (name.startsWith(prefix))
        headers.set(name.slice(prefix.length), value);
    }
    return headers;
  };

  const render = async (response: Response) => {
    currentHeaders = forwardedHeaders(response);
    const server = await import("./auth-server.ts");
    const { getViewerId } = await import("../../utilities/auth-server.ts");
    return { token: await server.getApiToken(), viewerId: await getViewerId() };
  };

  /** As `stubActorHost`, keeping the key set answering. */
  const withKeySet = async (install: () => void) => {
    install();
    const host = globalThis.fetch;
    const jwk = await exportJWK((await keys).publicKey);
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === JWKS_URL
        ? Response.json({ keys: [{ ...jwk, alg: "EdDSA", kid: "k1" }] })
        : host(input, init)) as typeof fetch;
  };

  const MARKED = `${SESSION}; ${SESSION_CHECKED_COOKIE}=1`;

  test("a navigation to Home inside the minute asks the actor host nothing before its GraphQL", async () => {
    await withKeySet(() => actorHostFor(() => "viewer-1"));

    // The first page load of the minute: one exchange, in the proxy.
    const first = await proxy(page(MARKED, "http://localhost:3000/"));
    assert.deepEqual(authCalls(), [TOKEN_URL]);
    const set = first.headers.getSetCookie();
    assert.ok(set.some((c) => c.startsWith(`${API_TOKEN_COOKIE}=`)));
    assert.equal(first.headers.get("cache-control"), "no-store");

    // Its render reads the forwarded cookie: no second exchange, no session.
    const firstRender = await render(first);
    assert.equal(firstRender.viewerId, "viewer-1");
    assert.ok(firstRender.token !== null);
    assert.deepEqual(authCalls(), [TOKEN_URL], "the render asked nothing");

    // The next navigation, inside the minute: nothing at all.
    allCalls = [];
    const second = await proxy(
      page(cookieJarAfter(MARKED, set), "http://localhost:3000/"),
    );
    const secondRender = await render(second);
    assert.equal(secondRender.viewerId, "viewer-1");
    assert.deepEqual(authCalls(), [], "no /token, no /get-session");
  });

  test("a token cookie minted for another session is replaced, never used", async () => {
    let viewer = "alice";
    await withKeySet(() => actorHostFor(() => viewer));
    const alice = await proxy(
      page("better-auth.session_token=alice.sig; cellar.session_checked=1"),
    );
    const alicesCookie = cookieJarAfter(
      "better-auth.session_token=alice.sig",
      alice.headers.getSetCookie(),
    )
      .split("; ")
      .find((c) => c.startsWith(`${API_TOKEN_COOKIE}=`));
    assert.ok(alicesCookie !== undefined);

    viewer = "bob";
    allCalls = [];
    const bob = await proxy(
      page(
        `better-auth.session_token=bob.sig; ${SESSION_CHECKED_COOKIE}=1; ${alicesCookie}`,
      ),
    );
    assert.deepEqual(authCalls(), [TOKEN_URL], "Bob's session is exchanged");
    const rendered = await render(bob);
    assert.equal(rendered.viewerId, "bob");
  });

  test("a forged token cookie is not believed: the viewer id comes from the session", async () => {
    await withKeySet(() => actorHostFor(() => "viewer-1"));
    const first = await proxy(page(MARKED));
    // Same session tag, but a token for someone else signed by another key.
    const forged = await sign("victim", forgerKeys);
    const headers = forwardedHeaders(first);
    const tag = /cellar\.api_token=([0-9a-f]+)\./.exec(
      headers.get("cookie") ?? "",
    )?.[1];
    assert.ok(tag !== undefined);
    currentHeaders = new Headers({
      cookie: `${MARKED}; ${API_TOKEN_COOKIE}=${tag}.${forged}`,
    });
    allCalls = [];
    const { getViewerId } = await import("../../utilities/auth-server.ts");
    assert.equal(await getViewerId(), "viewer-1");
    assert.ok(authCalls().some((url) => url.endsWith("/get-session")));
  });

  test("a revoked session is redirected to sign-in, and its token cookie cleared", async () => {
    let viewer: string | null = "viewer-1";
    await withKeySet(() => actorHostFor(() => viewer));
    const first = await proxy(page(MARKED));
    const jar = cookieJarAfter(MARKED, first.headers.getSetCookie());

    viewer = null; // revoked; the token cookie's minute has also run out
    const stale = jar.replace(
      /cellar\.api_token=([0-9a-f]+)\.[^;]*/,
      (_all, tag: string) =>
        `${API_TOKEN_COOKIE}=${tag}.${Buffer.from("{}").toString("base64url")}.e30.x`,
    );
    const next = await proxy(page(stale));
    assert.ok(
      next.headers
        .getSetCookie()
        .some(
          (c) => c.startsWith(`${API_TOKEN_COOKIE}=;`) && /Max-Age=0/.test(c),
        ),
    );
    currentHeaders = forwardedHeaders(next);
    const { getViewerId } = await import("../../utilities/auth-server.ts");
    await assert.rejects(getViewerId(), (error: unknown) =>
      String((error as { digest?: unknown }).digest).includes("/sign-in"),
    );
  });

  test("the token exchange and the daily check run side by side, not in turn", async () => {
    // Each answer waits until the other request has started: run one after
    // the other, the first would time out and the page would get no token.
    let started = 0;
    let release = () => {};
    const both = new Promise<void>((resolve) => {
      release = resolve;
    });
    const arrive = async () => {
      started += 1;
      if (started === 2) release();
      await Promise.race([
        both,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("ran in sequence")), 500),
        ),
      ]);
    };
    stubActorHost(
      async () => {
        await arrive();
        return Response.json(null);
      },
      async () => {
        await arrive();
        return Response.json({ token: await sign("viewer-1") });
      },
    );
    const response = await proxy(page(SESSION));
    const set = response.headers.getSetCookie();
    assert.ok(
      set.some((c) => c.startsWith(`${API_TOKEN_COOKIE}=`)),
      set.join(),
    );
    assert.match(
      markerOf(set) ?? "",
      new RegExp(`Max-Age=${CHECKED_MAX_AGE_SECONDS}\\b`),
    );
  });

  test("a signed-out server action is passed through, not redirected", async () => {
    stubActorHost(() => Response.json(null));
    const response = await proxy(
      new NextRequest("http://localhost:3000/wines/abc", {
        method: "POST",
        headers: { "next-action": "abc123" },
      }),
    );
    assert.equal(response.headers.get("location"), null);
    assert.equal(response.headers.get("x-middleware-next"), "1");
    assert.equal(allCalls.length, 0);
  });

  test("an actor host that fails leaves the page to exchange for itself", async () => {
    stubActorHost(
      () => Response.json(null),
      () => new Response(null, { status: 503 }),
    );
    const response = await proxy(page(MARKED));
    assert.equal(response.headers.get("location"), null);
    assert.equal(response.headers.get("x-middleware-next"), "1");
    assert.deepEqual(response.headers.getSetCookie(), []);
  });
});
