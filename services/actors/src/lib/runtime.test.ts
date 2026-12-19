/**
 * This suite runs on the **Bun** runtime, and this file is the only thing that
 * can tell you so.
 *
 * `package.json`'s test script is `bun run --bun vitest run`. Drop the `--bun`
 * and vitest's `#!/usr/bin/env node` shebang hands the whole tree back to Node:
 * all 877 tests still pass, the counts are identical, and the only visible
 * symptom is that the run takes about twice as long (7.6s -> 4.0s was the
 * measured difference). That is a silent revert of a deliberate decision, so
 * assert the runtime rather than trust the script string to still say what it
 * said when it was written.
 *
 * `process.versions.bun` is the check. `process.versions.node` is **not** — Bun
 * reports a synthetic Node version there (26.3.0 under bun 1.4.2), so a
 * Node-version assertion passes under Bun for a reason that has nothing to do
 * with Node being present.
 *
 * Two processes have to agree, and this checks both:
 *
 *   - the **worker** that imports the test files, asserted here;
 *   - `globalSetup` (`./test-db-setup.ts`), which provisions `cellar_test`
 *     before any test file loads. Measured in a single 71-file run: setup
 *     reported `bun=1.4.2` at pid 65024 and the worker `bun=1.4.2` at pid
 *     65151 — different processes, same runtime, and setup ran exactly once.
 *
 * Running this file on Node on purpose (to bisect a Bun bug, say) is a fine
 * thing to do; `node ./node_modules/.bin/vitest run` does it, and this one test
 * is expected to fail there. Nothing else in the suite depends on the runtime.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

it("executes on the Bun runtime, in the worker that imports the tests", () => {
  expect(
    process.versions.bun,
    "services/actors' suite is pinned to Bun by `bun run --bun vitest run`; " +
      "this worker is not running Bun. Either `--bun` was dropped from the " +
      "test script, or vitest was invoked directly through Node.",
  ).toBeTypeOf("string");
  expect(typeof (globalThis as { Bun?: unknown }).Bun).toBe("object");
});

/**
 * What starts the long-lived process, asserted because nothing imports it:
 * the strings live in `package.json`'s `start` (dev: `dapr.template.yaml` and
 * the dev compose run the TypeScript source with bun, L5) and in
 * `services/actors/Dockerfile` (production: a `bun compile` binary, L4).
 *
 * bun15 removed the Node path. The image holds no `bun`, no source and no
 * `node_modules`, so `node src/index.ts` could not run in it, and `start:node`
 * would be a rollback that does not exist; a rollback is the previous image.
 * `node` stays in the image for tooling only (the deploy guard, healthchecks).
 * The measurements behind running compiled are in
 * `docs/architecture/findings/bun-actor-host.md`.
 */
it("runs the source on bun in dev, and the compiled binary in the image", async () => {
  const manifest = await import("../../package.json", {
    with: { type: "json" },
  });
  const scripts = (manifest.default as { scripts: Record<string, string> })
    .scripts;

  expect(
    scripts.start,
    "services/actors' `start` script runs the source on bun (dev lane, L5)",
  ).toBe("bun src/index.ts");
  expect(
    Object.values(scripts).filter((script) =>
      /\bnode src\/index\.ts\b/.test(script),
    ),
    "no script may run the host on Node any more; production runs /app/server",
  ).toEqual([]);
  expect(scripts).not.toHaveProperty("start:node");

  const dockerfile = readFileSync(
    fileURLToPath(new URL("../../Dockerfile", import.meta.url)),
    "utf8",
  );
  const instructions = dockerfile
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n");
  expect(instructions, "the image runs the compiled host").toMatch(
    /^CMD \["\/app\/server"\]$/m,
  );
  expect(
    instructions,
    "/app/server is compiled from src/main.ts, the dispatcher",
  ).toMatch(
    /bun compile services\/actors\/src\/main\.ts --outfile \/out\/server/,
  );
  expect(
    instructions.match(/\bbun compile\b/g),
    "one binary: each `bun compile` output embeds the whole runtime (F-12)",
  ).toHaveLength(1);
  expect(instructions).toMatch(/^ENV MIGRATIONS_DIR=\/app\/migrations$/m);
  // The runtime stage has no bun binary to run source with.
  const runtime = instructions.slice(instructions.lastIndexOf("\nFROM "));
  expect(runtime).not.toMatch(/\/usr\/local\/bin\/bun|COPY services\//);
});

/**
 * `/app/server` is one binary with the tools as subcommands (FR-6), and the
 * dispatcher (`src/main.ts`) must keep them apart: a tool runs none of the
 * host's boot, and the host runs no tool's `main`. Proved on a real
 * `bun compile` of the entry, because how a bundled module sees
 * `import.meta.main` / `import.meta.url` is exactly what decides whether a
 * tool's own entry guard fires inside the binary.
 */
describe("the compiled /app/server dispatcher", () => {
  const actorsRoot = fileURLToPath(new URL("../../", import.meta.url));
  const migrationsDir = fileURLToPath(
    new URL("../../../../packages/db/migrations", import.meta.url),
  );
  let dir = "";
  let server = "";

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "actors-main-"));
    server = join(dir, "server");
    const built = spawnSync(
      process.execPath,
      ["compile", "src/main.ts", "--outfile", server],
      { cwd: actorsRoot, encoding: "utf8" },
    );
    expect(built.status, `bun compile failed:\n${built.stderr}`).toBe(0);
  }, 180_000);

  afterAll(() => {
    if (dir !== "") rmSync(dir, { recursive: true, force: true });
  });

  /** Run the binary in an empty directory with no inherited environment. */
  const run = (args: readonly string[], env: Record<string, string> = {}) => {
    const result = spawnSync(server, args, {
      cwd: dir,
      encoding: "utf8",
      env: { PATH: "/usr/bin:/bin", ...env },
      timeout: 30_000,
    });
    return {
      status: result.status,
      out: result.stdout,
      err: result.stderr,
      all: `${result.stdout}${result.stderr}`,
    };
  };

  /** What the host prints when it boots, and what each tool prints. */
  const HOST = /readAuthConfig|\[process\.fatal\]|\[auth\]|bootPreflight/;
  const TOOL_OUTPUT = /db:migrate|usage: |rotate-jwks|operator:/;

  it("`migrate` with no database fails with migrate's own error and none of the host's boot", () => {
    const result = run(
      ["migrate", "--status", "--url", "postgres://nobody:x@127.0.0.1:1/none"],
      { MIGRATIONS_DIR: migrationsDir },
    );
    expect(result.err).toMatch(/^db:migrate: FAILED: ECONNREFUSED\b/m);
    expect(result.status).toBe(1);
    expect(result.all).not.toMatch(HOST);
  });

  it("`migrate` with no arguments is migrate's usage error, status 2", () => {
    const result = run(["migrate"]);
    expect(result.status).toBe(2);
    expect(result.err).toContain("in the actors image: /app/server migrate");
    expect(result.all).not.toMatch(HOST);
  });

  it("`operator` and `rotate-jwks` print usage in the subcommand form", () => {
    const operator = run(["operator", "--help"]);
    expect(operator.status).toBe(2);
    expect(operator.err).toContain("usage: /app/server operator drain");
    expect(operator.all).not.toMatch(HOST);
    // Only the dispatcher's call ran: had operator.ts's own entry guard also
    // fired inside the binary, it would read ["operator", "--help"] from argv,
    // reject "operator" as a command and print usage a second time, which in
    // production means `/app/server operator drain` exits 2 part-way through.
    expect(operator.err).toContain("operator: unknown command --help");
    expect(operator.err).not.toContain("unknown command operator");
    expect(
      operator.err.split("usage: /app/server operator drain").length - 1,
    ).toBe(1);

    const rotate = run(["rotate-jwks", "--help"]);
    expect(rotate.status).toBe(0);
    expect(rotate.out).toMatch(/^usage: \/app\/server rotate-jwks <command>/);
    expect(rotate.all).not.toMatch(HOST);
  });

  it("no subcommand (or an unknown one) boots the host, and runs no tool", () => {
    for (const args of [[], ["serve"]]) {
      const result = run(args);
      // No configuration: the host's own boot refuses, exactly as before.
      expect(result.status, result.all).toBe(1);
      expect(result.err).toMatch(/readAuthConfig/);
      expect(result.all).not.toMatch(TOOL_OUTPUT);
    }
  });
});
