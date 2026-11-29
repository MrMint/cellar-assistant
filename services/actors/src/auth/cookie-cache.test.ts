/**
 * The session cookie cache (`session.cookieCache` in `./auth.ts`): what it
 * saves, and the bound on what it costs.
 *
 *   - A fresh `session_data` cookie answers `/get-session` with no read of the
 *     `session` row. Shown by deleting the row and getting the session anyway.
 *   - Once `maxAge` has passed, the next read goes to Postgres, so a revoked
 *     session and a disabled user are refused. Inside it they are not; that
 *     window is the cost, and the reason `maxAge` is short.
 *   - Sign-out expires `session_data` along with the token, so the browser
 *     that signs out is signed out at once.
 *
 * The scratch database is `./auth-tables.sql` only, with no
 * `…_disabled_user_ends_sessions` trigger, so "disabled" here means the row
 * survives and only the application guards could refuse it.
 *
 * Needs a Postgres: the stack's on 5433 by default, or `AUTH_TEST_ADMIN_URL`.
 */
import { hash as bcryptHash } from "bcryptjs";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthInstance } from "./auth.ts";
import { SESSION_CACHE_SECONDS } from "./config.ts";
import { makeTestAuth, resetScratchDatabase } from "./testing.ts";

const BASE = "http://localhost:3002";
const PASSWORD = "123456789";
const DATA_COOKIE = "better-auth.session_data";
const TOKEN_COOKIE = "better-auth.session_token";

const withClient = async <T>(
  url: string,
  fn: (client: Client) => Promise<T>,
): Promise<T> => {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
};

const seedUser = async (url: string, id: string, email: string) => {
  const hash = await bcryptHash(PASSWORD, 4);
  await withClient(url, async (client) => {
    await client.query(
      `INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at, role, locale, disabled)
       VALUES ($1, 'someone', $2, true, now(), now(), 'user', 'en', false)`,
      [id, email],
    );
    await client.query(
      `INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, 'credential', $2, $3, now(), now())`,
      [id, id, hash],
    );
  });
};

/** A browser's cookie jar, as far as `Set-Cookie` name, value and expiry go. */
class Jar {
  readonly cookies = new Map<string, string>();

  apply(response: Response): this {
    for (const line of response.headers.getSetCookie()) {
      const [pair = "", ...attributes] = line.split(";");
      const separator = pair.indexOf("=");
      const name = pair.slice(0, separator).trim();
      const value = pair.slice(separator + 1);
      const expired = attributes.some((attribute) =>
        /^\s*max-age=0\s*$/i.test(attribute),
      );
      if (expired || value === "") this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return this;
  }

  header(): string {
    return [...this.cookies]
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
  }
}

const signIn = async (auth: AuthInstance, email: string): Promise<Jar> => {
  const response = await auth.handler(
    new Request(`${BASE}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: PASSWORD }),
    }),
  );
  expect(response.status).toBe(200);
  return new Jar().apply(response);
};

const get = (auth: AuthInstance, path: string, jar: Jar) =>
  auth.handler(
    new Request(`${BASE}/api/auth${path}`, {
      headers: { cookie: jar.header() },
    }),
  );

const sessionUserId = async (response: Response): Promise<string | null> => {
  const body = (await response.json()) as { user?: { id?: string } } | null;
  return body?.user?.id ?? null;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("the session cookie cache", () => {
  let url: string;
  let auth: AuthInstance;
  let shortAuth: AuthInstance;
  let offAuth: AuthInstance;
  const closers: (() => Promise<void>)[] = [];

  const CACHED = "3a4b5c6d-7e8f-4a1b-9c2d-3e4f5a6b7c81";
  const REVOKED = "3a4b5c6d-7e8f-4a1b-9c2d-3e4f5a6b7c82";
  const DISABLED = "3a4b5c6d-7e8f-4a1b-9c2d-3e4f5a6b7c83";
  const SIGNS_OUT = "3a4b5c6d-7e8f-4a1b-9c2d-3e4f5a6b7c84";
  const UNCACHED = "3a4b5c6d-7e8f-4a1b-9c2d-3e4f5a6b7c85";

  beforeAll(async () => {
    url = await resetScratchDatabase("auth_test_cookie_cache");
    await seedUser(url, CACHED, "cached@test.com");
    await seedUser(url, REVOKED, "revoked@test.com");
    await seedUser(url, DISABLED, "disabled@test.com");
    await seedUser(url, SIGNS_OUT, "signs-out@test.com");
    await seedUser(url, UNCACHED, "uncached@test.com");
    // The configuration production runs, one with a one-second cache so the
    // expiry can be waited out, and one with the cache off.
    const made = [
      makeTestAuth(url),
      makeTestAuth(url, { sessionCacheSeconds: 1 }),
      makeTestAuth(url, { sessionCacheSeconds: 0 }),
    ];
    [auth, shortAuth, offAuth] = made.map((created) => created.auth) as [
      AuthInstance,
      AuthInstance,
      AuthInstance,
    ];
    for (const created of made) closers.push(() => created.pool.end());
  }, 60_000);

  afterAll(async () => {
    await Promise.all(closers.map((close) => close()));
  });

  it("is a minute long by default", () => {
    expect(SESSION_CACHE_SECONDS).toBeLessThanOrEqual(60);
  });

  it("answers /get-session from the cookie, without the session row", async () => {
    const jar = await signIn(auth, "cached@test.com");
    expect(jar.cookies.has(DATA_COOKIE)).toBe(true);
    expect(await sessionUserId(await get(auth, "/get-session", jar))).toBe(
      CACHED,
    );

    // With the row gone, only the cookie can be answering.
    await withClient(url, (client) =>
      client.query(`DELETE FROM session WHERE user_id = $1`, [CACHED]),
    );
    expect(await sessionUserId(await get(auth, "/get-session", jar))).toBe(
      CACHED,
    );
    // Without the cache cookie, the same token is refused straight away.
    jar.cookies.delete(DATA_COOKIE);
    expect(await sessionUserId(await get(auth, "/get-session", jar))).toBe(
      null,
    );
  });

  it("refuses a revoked session once maxAge has passed", async () => {
    const jar = await signIn(shortAuth, "revoked@test.com");
    await withClient(url, (client) =>
      client.query(`DELETE FROM session WHERE user_id = $1`, [REVOKED]),
    );
    // Inside the window: still answered. This is the cost.
    expect((await get(shortAuth, "/token", jar)).status).toBe(200);

    await wait(1_200);
    expect((await get(shortAuth, "/token", jar)).status).toBe(401);
    expect(await sessionUserId(await get(shortAuth, "/get-session", jar))).toBe(
      null,
    );
  });

  it("mints no JWT for a disabled user once maxAge has passed", async () => {
    const jar = await signIn(shortAuth, "disabled@test.com");
    await withClient(url, (client) =>
      client.query(`UPDATE "user" SET disabled = true WHERE id = $1`, [
        DISABLED,
      ]),
    );
    // The cached user predates the flip, so the guard has nothing to refuse.
    expect((await get(shortAuth, "/token", jar)).status).toBe(200);

    await wait(1_200);
    const refused = await get(shortAuth, "/token", jar);
    expect(refused.status).toBe(401);
    expect(await refused.text()).not.toContain("token");
  });

  it("is cleared by sign-out, so the browser is signed out at once", async () => {
    const jar = await signIn(auth, "signs-out@test.com");
    expect(await sessionUserId(await get(auth, "/get-session", jar))).toBe(
      SIGNS_OUT,
    );

    const signOut = await auth.handler(
      new Request(`${BASE}/api/auth/sign-out`, {
        method: "POST",
        headers: { cookie: jar.header(), origin: BASE },
      }),
    );
    expect(signOut.status).toBe(200);
    jar.apply(signOut);
    expect(jar.cookies.has(DATA_COOKIE)).toBe(false);
    expect(jar.cookies.has(TOKEN_COOKIE)).toBe(false);

    expect(await sessionUserId(await get(auth, "/get-session", jar))).toBe(
      null,
    );
    expect((await get(auth, "/token", jar)).status).toBe(401);
  });

  it("sets no cache cookie when switched off", async () => {
    const jar = await signIn(offAuth, "uncached@test.com");
    expect(jar.cookies.has(TOKEN_COOKIE)).toBe(true);
    expect(jar.cookies.has(DATA_COOKIE)).toBe(false);
  });
});
