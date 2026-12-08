// The stack side of `board-shot routes`: this worktree's web port, the fixture CLI, and sign-in.
// Takes the place of Fettle's lib.mjs `target` and `signedContext` (a health-app session) and
// step-run.mjs `fixtureRegistry`.
//
//   defaultBaseUrl()       this worktree's web port (`bun run dev:env`'s WEB_PORT, the port
//                          `bun run dev:ports` lists for the Next dev server)
//   answers(base)          whether anything serves there
//   refusal(base, flags)   why a run must not go on (L9: a fixture run against the shared :3003)
//   fixtures / applyFixture    `bun run dev:fixture` (S3)
//   signIn(base, email)    a storageState over HTTP, as packages/e2e/global-setup.ts mints one (L10)
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { request } from "playwright";
import { firstLine } from "./lib.ts";

/** The seeded accounts' password (services/actors/scripts/fixtures/lib/api.ts PASSWORD). */
export const PASSWORD = "123456789";

/** The two accounts `dev:seed` makes, for a user no cast names. */
export const SEEDED_EMAILS: Readonly<Record<string, string>> = {
  test: "test@test.com",
  test2: "test2@test.com",
};

/** The shared lane's client, which serves a baked image of nobody's worktree (L9). */
export const SHARED_CLIENT_PORT = "3003";

/** The worktree root: `git rev-parse --show-toplevel` from `cwd`. */
export function worktreeRoot(cwd = process.cwd()): string {
  const run = spawnSync("git", ["rev-parse", "--show-toplevel"], {
    cwd,
    encoding: "utf8",
  });
  if (run.status !== 0) throw new Error(`not inside a git checkout: ${cwd}`);
  return run.stdout.trim();
}

/** WEB_PORT out of `bun run dev:env`'s exports; null when it names none. */
export function webPortOf(envOutput: string): string | null {
  return /^(?:export\s+)?WEB_PORT=(\d+)\s*$/m.exec(envOutput)?.[1] ?? null;
}

/** This worktree's client URL, from `bun run dev:env` (the port `dev:ports` lists). */
export function defaultBaseUrl(root: string): string {
  const run = spawnSync("bun", ["run", "--silent", "dev:env"], {
    cwd: root,
    encoding: "utf8",
  });
  const port = run.status === 0 ? webPortOf(run.stdout) : null;
  if (port === null)
    throw new Error(
      `bun run dev:env named no WEB_PORT (exit ${run.status}): pass --base-url <url>`,
    );
  return `http://localhost:${port}`;
}

/** Whether anything answers HTTP at `base` (any status). */
export async function answers(
  base: string,
  timeoutMs = 5_000,
): Promise<boolean> {
  try {
    await fetch(base, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    return true;
  } catch {
    return false;
  }
}

/** What to tell someone whose base URL answers nothing. */
export function nothingListening(base: string): string {
  return `nothing answers at ${base}: start this worktree's client with \`bun run dev:client\` (S6), or run your own \`bun run dev\` on that port; agents never start a host next process`;
}

/** Why a routes run must not go on, or null (L9). */
export function refusal(
  base: string,
  { noFixture }: { noFixture: boolean },
): string | null {
  let port: string;
  try {
    const u = new URL(base);
    port = u.port || (u.protocol === "https:" ? "443" : "80");
  } catch {
    return `--base-url ${base} is not a URL`;
  }
  if (port === SHARED_CLIENT_PORT && !noFixture) {
    return `refusing a fixture run against :${SHARED_CLIENT_PORT}: the shared lane's client serves a baked image reading the shared database, not this worktree's stack. Use this worktree's \`bun run dev:client\`, or pass --no-fixture to shoot what it holds`;
  }
  return null;
}

/**
 * The environment `dev:fixture` runs in. L74: it restarts the lane's actor host, and the caller's
 * environment outranks infra/.env there (`export_passthrough` in scripts/stack/stack.sh), so the
 * board stack always comes back on the scripted AI provider: every read answers from
 * fixture-answers.json under the step's `ai scenario`, never from whatever model infra/.env names.
 */
export function boardStackEnv(
  env: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  return { ...env, AI_PROVIDER: "fixture" };
}

/** Runs `bun run dev:fixture …` at the worktree root; throws with its last line when it fails. */
function devFixture(root: string, args: readonly string[]): string {
  const run = spawnSync("bun", ["run", "--silent", "dev:fixture", ...args], {
    cwd: root,
    env: boardStackEnv(),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (run.error)
    throw new Error(
      `bun run dev:fixture ${args.join(" ")}: ${firstLine(run.error)}`,
    );
  if (run.status !== 0) {
    const tail =
      `${run.stderr ?? ""}\n${run.stdout ?? ""}`.trim().split("\n").pop() ?? "";
    throw new Error(
      `bun run dev:fixture ${args.join(" ")} exited ${run.status}: ${tail}`,
    );
  }
  return run.stdout;
}

/** `bun run dev:fixture --list --json`'s text. Throws when the script is missing or fails. */
export function listFixtures(root: string): string {
  return devFixture(root, ["--list", "--json"]);
}

/**
 * Applies a fixture to this worktree's stack and writes its cast to `castFile` (`--export-cast`,
 * L11) in the same run: `dev:fixture` exports only alongside a named fixture.
 */
export function applyFixture(
  root: string,
  name: string,
  castFile: string,
): void {
  mkdirSync(dirname(castFile), { recursive: true });
  devFixture(root, [name, "--export-cast", castFile]);
}

/** Where a user's storageState is kept (L10): gitignored, under `.review/board-harness/`. */
export function statePath(root: string, fixture: string, user: string): string {
  const safe = (s: string) => s.replace(/[^\w.-]+/g, "_");
  return join(
    root,
    ".review",
    "board-harness",
    `${safe(fixture)}.${safe(user)}.state.json`,
  );
}

/**
 * Signs `email` in over HTTP (POST /api/auth/sign-in/email with an `origin` header, as
 * packages/e2e/global-setup.ts does) and writes the session as a Playwright storageState to `path`.
 * Throws naming the status when the app refuses.
 */
export async function signIn(
  base: string,
  email: string,
  path: string,
  password = PASSWORD,
): Promise<void> {
  const ctx = await request.newContext({ baseURL: base });
  try {
    const res = await ctx.post("/api/auth/sign-in/email", {
      headers: { origin: base, "content-type": "application/json" },
      data: { email, password, rememberMe: true },
      timeout: 30_000,
    });
    if (!res.ok()) {
      throw new Error(
        `sign-in as ${email} answered ${res.status()}: ${(await res.text()).slice(0, 160)}`,
      );
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(await ctx.storageState(), null, 1));
  } finally {
    await ctx.dispose();
  }
}
