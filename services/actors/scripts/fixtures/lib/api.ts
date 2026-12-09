/**
 * Shared helpers for fixture stages and the fixture runner (boards-cast plan, MC-api).
 *
 * Copied from `../../demo-seed.ts` (which exports nothing and stays unedited in this build), by
 * the build lead as the seam between S3 and S4. S4 owns this file from here; a change to an
 * exported signature is a hand-off row to S3.
 */
import { createHash } from "node:crypto";

export interface FixtureEnv {
  readonly databaseUrl: string;
  readonly authUrl: string;
  readonly apiUrl: string;
  readonly origin: string;
  /** CELLAR_FIXTURE_TODAY at noon UTC, or now. Never later than now (plan L21). */
  readonly today: Date;
}

/**
 * Each stack setting: its flag, then its variable. None has a default (fix round, FR-4): a stage
 * run by hand outside `stack.sh fixture` once fell back to the shared lane's ports and wrote a
 * scale corpus, with SQL backdates, into the shared database.
 */
const SETTINGS = [
  ["databaseUrl", "database-url", "DATABASE_URL"],
  ["authUrl", "auth-url", "BETTER_AUTH_URL"],
  ["apiUrl", "api-url", "GRAPHQL_API_URL"],
  ["origin", "origin", "AUTH_TRUSTED_ORIGIN"],
] as const;

/**
 * The stack a run writes to, from `argv` flags and then `environ` variables. Throws naming every
 * setting that is missing: there is no default stack.
 */
export function readEnv(
  argv: readonly string[],
  environ: Readonly<Record<string, string | undefined>>,
  now: number = Date.now(),
): FixtureEnv {
  const flag = (name: string): string | undefined => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const raw = environ.CELLAR_FIXTURE_TODAY;
  let today = new Date(now);
  if (raw !== undefined && raw !== "") {
    const d = new Date(`${raw}T12:00:00Z`);
    if (Number.isNaN(d.getTime()))
      throw new Error(`CELLAR_FIXTURE_TODAY is not an ISO date: ${raw}`);
    if (d.getTime() > now + 86_400_000)
      throw new Error(`CELLAR_FIXTURE_TODAY ${raw} is later than today`);
    today = d.getTime() > now ? new Date(now) : d;
  }
  const values: Partial<Record<(typeof SETTINGS)[number][0], string>> = {};
  const missing: string[] = [];
  for (const [key, name, variable] of SETTINGS) {
    const v = flag(name) ?? environ[variable];
    if (v === undefined || v === "") missing.push(`${variable} (or --${name})`);
    else values[key] = v;
  }
  if (missing.length > 0) {
    throw new Error(
      `fixture scripts have no default stack; set ${missing.join(", ")}.\n` +
        "  Run them through `bun run dev:fixture`, which sets all four for this worktree's stack.",
    );
  }
  return {
    databaseUrl: values.databaseUrl ?? "",
    authUrl: values.authUrl ?? "",
    apiUrl: values.apiUrl ?? "",
    origin: values.origin ?? "",
    today,
  };
}

let cached: FixtureEnv | undefined;

/** The stack this run writes to; flags win over the environment. No defaults (FR-4). */
export function env(): FixtureEnv {
  cached ??= readEnv(process.argv, process.env);
  return cached;
}

/**
 * The seed's "now": the fixture's day (`CELLAR_FIXTURE_TODAY`, noon UTC, L33) when one is set,
 * and never later than the wall clock, since logDrink refuses a future drankAt.
 */
export const seedNow = (
  today: string | undefined,
  wall: number = Date.now(),
): number => {
  if (today === undefined || today === "") return wall;
  const at = Date.parse(`${today}T12:00:00Z`);
  if (Number.isNaN(at))
    throw new Error(`CELLAR_FIXTURE_TODAY is not an ISO date: ${today}`);
  return Math.min(at, wall);
};

export const PASSWORD = "123456789";
const DAY = 86_400_000;

/**
 * The hour (UTC) a fixture's dated rows sit at: local midday across the US (10:00 Pacific, 13:00
 * Eastern) and evening in Europe, so a browser in any of those zones reads the same calendar day
 * the seed meant (FI2-13: rows at 01:00–03:00 UTC showed the day before in US zones).
 */
export const MIDDAY_UTC = 18;

/**
 * A moment `d` days before today, never in the future (logDrink refuses a future drankAt). Keep
 * `hourUtc` within a few hours of `MIDDAY_UTC`, or the row crosses midnight in some zone.
 */
export function daysAgo(d: number, hourUtc = MIDDAY_UTC): Date {
  return dayBack(env().today.getTime(), d, hourUtc);
}

/**
 * `daysAgo` from an explicit day: `d` days before `todayMs`'s UTC date at `hourUtc`, never later
 * than `nowMs` (then two hours before it).
 */
export function dayBack(
  todayMs: number,
  d: number,
  hourUtc = MIDDAY_UTC,
  nowMs: number = Date.now(),
): Date {
  const at = new Date(todayMs - d * DAY);
  at.setUTCHours(hourUtc, (d * 7) % 60, 0, 0);
  return at.getTime() > nowMs - 60_000 ? new Date(nowMs - 2 * 3_600_000) : at;
}

/**
 * F-201 (FI2-13, RV2-11): how many days later than its offset counts a row must sit to land on
 * the day the boards draw. The boards' cast was exported, in a US zone, from a run whose demo
 * stage counted from the wall clock (the day after the fixture's day, in UTC) and whose scale
 * stage counted from the fixture's day, with opened, emptied and rating rows at 01:00–03:00 UTC.
 * So the boards draw demo drink logs and bottle dates a day later than the fixture's day minus
 * the offset, and scale's opened and emptied dates a day earlier. Every other row (demo's opened,
 * emptied and ratings; scale's bottle dates and drink logs) lands on its offset. Measured against
 * Cellars-Shelves' and Cellars-Pour's casts on a `full` applied at 2026-12-02: 44 of 44 demo
 * bottles, 6 of 6 Ridge check-ins, 14 of 14 scale opened and 14 of 14 scale finished.
 */
export const BOARD_DAY_SHIFT = {
  demoLog: 1,
  demoAcquired: 1,
  scaleOpened: -1,
  scaleEmptied: -1,
} as const;

/** The offset to pass `daysAgo` so a row of `kind` lands on the boards' day. */
export const boardDaysAgo = (
  d: number,
  kind: keyof typeof BOARD_DAY_SHIFT,
): number => d - BOARD_DAY_SHIFT[kind];

/** A uuid hashed from `key`, shaped as v5 so every uuid validator accepts it. */
export function fixtureId(key: string): string {
  const h = createHash("sha256").update(`cellar-fixture:${key}`).digest("hex");
  const variant = ((Number.parseInt(h.charAt(16), 16) & 0x3) | 0x8).toString(
    16,
  );
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** mulberry32 seeded from `seed`: the same sequence on every run. */
export function rng(seed: string): () => number {
  let a = Number.parseInt(
    createHash("sha256").update(seed).digest("hex").slice(0, 8),
    16,
  );
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Sign up; an existing account is fine. */
export async function signUp(u: {
  email: string;
  name: string;
}): Promise<void> {
  const { authUrl, origin } = env();
  const res = await fetch(`${authUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ email: u.email, password: PASSWORD, name: u.name }),
  });
  if (res.ok) return;
  const body = await res.text();
  if (/already exists|ALREADY_EXISTS/i.test(body)) return;
  throw new Error(`sign-up ${u.email}: ${res.status} ${body}`);
}

const tokens = new Map<string, { token: string; at: number }>();

/** A JWT for `email`, cached for five minutes. */
export async function tokenFor(email: string): Promise<string> {
  const hit = tokens.get(email);
  if (hit !== undefined && Date.now() - hit.at < 5 * 60_000) return hit.token;
  const { authUrl, origin } = env();
  const res = await fetch(`${authUrl}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (!res.ok) {
    throw new Error(
      `sign-in ${email}: ${res.status} ${await res.text()}\n` +
        `  (is ${origin} in this stack's AUTH_TRUSTED_ORIGINS?)`,
    );
  }
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const tok = await fetch(`${authUrl}/api/auth/token`, {
    headers: { cookie, origin },
  });
  if (!tok.ok)
    throw new Error(`token ${email}: ${tok.status} ${await tok.text()}`);
  const { token } = (await tok.json()) as { token: string };
  tokens.set(email, { token, at: Date.now() });
  return token;
}

// biome-ignore lint/suspicious/noExplicitAny: raw GraphQL responses; each caller reads the one field its document asked for
export type Data = Record<string, any>;

/** Run a GraphQL document as `email`; throws on any GraphQL error. */
export async function call(
  email: string,
  query: string,
  variables: Record<string, unknown> = {},
): Promise<Data> {
  const res = await fetch(env().apiUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${await tokenFor(email)}`,
    },
    body: JSON.stringify({ query, variables }),
  });
  const text = await res.text();
  let body: { data?: Data; errors?: { message: string }[] };
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`non-JSON response ${res.status}: ${text.slice(0, 300)}`);
  }
  if (body.errors?.length) {
    throw new Error(`GraphQL: ${body.errors.map((e) => e.message).join("; ")}`);
  }
  return body.data ?? {};
}

/* -------------------------------------------------------------------------- */
/* S4's additions: new exports only; the signatures above are S3's contract.   */
/* -------------------------------------------------------------------------- */

/**
 * Marks a GraphQL document, as `demo-seed.ts` does. A `${…}` may name a module-level `const` string
 * or number (a shared selection, a page size): `fixture-documents.test.ts` in services/client
 * resolves those to validate every document offline, and refuses any other substitution.
 */
export const gql = (
  strings: TemplateStringsArray,
  ...values: readonly (string | number)[]
): string =>
  strings.reduce(
    (out, s, i) => out + s + (i < values.length ? values[i] : ""),
    "",
  );

/** An ISO calendar date. */
export const isoDate = (d: Date): string => d.toISOString().slice(0, 10);

/**
 * The one result field of a mutation: returns it when its `__typename` is `expected`, null for a
 * `ConflictError` when `conflictOk`, and throws otherwise (so a stage exits non-zero).
 */
export async function run(
  email: string,
  query: string,
  variables: Record<string, unknown>,
  expected: string,
  opts: { readonly conflictOk?: boolean } = {},
): Promise<Data | null> {
  const data = await call(email, query, variables);
  const field = Object.values(data)[0] as Data | undefined;
  if (field === undefined || field === null) throw new Error("empty result");
  if (field.__typename === expected) return field;
  if (opts.conflictOk && field.__typename === "ConflictError") return null;
  throw new Error(
    `${field.__typename}: ${field.message ?? JSON.stringify(field)}`,
  );
}

/**
 * Poll until `check` passes, for rows the outbox writes a moment later. 60 s by default: at load
 * average ~35-50 (measured 2026-12-06) an item create took longer than 20 s to deliver and `scale`
 * died with "timed out waiting for item …".
 */
export async function eventually(
  check: () => Promise<boolean>,
  what: string,
  timeoutMs = 60_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** Run `fn` over `xs`, at most `width` at a time; the first failure rejects. */
export async function pool<T>(
  xs: readonly T[],
  width: number,
  fn: (x: T, n: number) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < xs.length) {
      const n = next++;
      await fn(xs[n] as T, n);
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, xs.length) }, worker));
}
