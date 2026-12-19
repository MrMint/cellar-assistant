/**
 * What runs services/api, asserted rather than trusted to a string.
 *
 * 1. **The suite runs on Bun.** `package.json`'s test script is
 *    `bun run --bun vitest run`. Drop the `--bun` and vitest's
 *    `#!/usr/bin/env node` shebang hands the whole tree back to Node: every
 *    test still passes and the only symptom is a slower run. `process.versions.bun`
 *    is the check, inside a **worker** (the pool that imports the test files),
 *    not `process.versions.node`, which Bun fakes.
 *
 * 2. **Dev runs the source on Bun; production runs a compiled binary** (bun15,
 *    L4/L5). `start` is `bun src/index.ts`, which is what the dev compose lane
 *    and `dapr run` execute. The production image compiles that entry point
 *    with `bun compile` and its runtime stage runs `/app/server` and nothing
 *    else (the MC-image contract). The `node src/index.ts` lane is gone: there
 *    is no `start:node` and no node CMD, and these tests fail if either
 *    returns, because a node path that nothing measures is a rollback that
 *    does not work when it is needed.
 *
 * 3. **The release version is the same everywhere** (MC-version). `api.boot`
 *    reports the root `package.json`'s version through a static JSON import,
 *    so the bundler embeds it. The last block compiles the entry point and
 *    runs the binary from a directory with no `package.json` in reach, and
 *    runs `bun src/index.ts`, and both must print the same version.
 *
 * `dapr.template.yaml`'s per-app `command:` (the host dev lane) is shared with
 * services/actors and is not asserted here.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

it("executes on the Bun runtime, in the worker that imports the tests", () => {
  expect(
    process.versions.bun,
    "services/api's suite is pinned to Bun by `bun run --bun vitest run`; " +
      "this worker is not running Bun. Either `--bun` was dropped from the " +
      "test script, or vitest was invoked directly through Node.",
  ).toBeTypeOf("string");
  expect(typeof (globalThis as { Bun?: unknown }).Bun).toBe("object");
});

const read = (relative: string): string =>
  readFileSync(new URL(relative, import.meta.url), "utf8");

const scripts = (): Record<string, string> =>
  (
    JSON.parse(read("../package.json")) as {
      scripts: Record<string, string>;
    }
  ).scripts;

/** The Dockerfile's stage named `name`, up to the next `FROM`. */
const stage = (dockerfile: string, name: string): string => {
  const start = dockerfile.search(new RegExp(`^FROM .* AS ${name}$`, "m"));
  if (start < 0) throw new Error(`no stage named ${name} in the Dockerfile`);
  const next = dockerfile.slice(start + 1).search(/^FROM /m);
  return next < 0
    ? dockerfile.slice(start)
    : dockerfile.slice(start, start + 1 + next);
};

it("starts the source on Bun in dev, and has no Node lane", () => {
  expect(
    scripts().start,
    "`start` is what the dev lane runs; it executes the TypeScript on bun.",
  ).toMatch(/^bun\s+src\/index\.ts$/);
  const nodeLanes = Object.entries(scripts()).filter(([, command]) =>
    /^node\s+src\//.test(command),
  );
  expect(
    nodeLanes,
    "bun15 removed the `node src/index.ts` lane (L4). If it is back on " +
      "purpose, say so here and in services/api/Dockerfile.",
  ).toEqual([]);
});

describe("the production image runs the compiled binary (MC-image)", () => {
  const dockerfile = read("../Dockerfile");
  const runtime = stage(dockerfile, "runtime");
  const build = stage(dockerfile, "build");

  it("compiles the entry point ahead of time in the build stage", () => {
    expect(build).toMatch(
      /^RUN bun compile \.\/src\/index\.ts --outfile \/out\/server$/m,
    );
    expect(build, "L6: AOT, never --no-aot").not.toContain("--no-aot");
  });

  it("runs /app/server from /app as node, with no bun, source or node_modules", () => {
    // The runtime stage starts from the digest-pinned node base, not from a
    // stage that carries the bun binary.
    expect(runtime).toMatch(
      /^FROM node:26-bookworm-slim@sha256:[0-9a-f]{64} AS runtime$/m,
    );
    expect(runtime).toMatch(/^WORKDIR \/app$/m);
    expect(runtime).toMatch(/^COPY --from=build \/out\/server \/app\/server$/m);
    expect(runtime).toMatch(/^USER node$/m);
    expect(runtime).toMatch(/^ENV NODE_ENV=production$/m);
    expect(runtime).toMatch(/^CMD \["\/app\/server"\]$/m);
    const copies = runtime.split("\n").filter((line) => /^COPY\b/.test(line));
    expect(
      copies,
      "the runtime stage copies the binary and nothing else",
    ).toEqual(["COPY --from=build /out/server /app/server"]);
    expect(runtime, "no bun in the runtime stage").not.toMatch(/\bbun\b/);
  });

  it("pins every base image by digest (L21)", () => {
    const froms = dockerfile
      .split("\n")
      .filter((line) => /^FROM node:/.test(line));
    expect(froms.length).toBeGreaterThanOrEqual(2);
    for (const from of froms) expect(from).toMatch(/@sha256:[0-9a-f]{64} /);
    expect(dockerfile).toMatch(/oven\/bun:[\d.]+@sha256:[0-9a-f]{64} /);
  });
});

/* -------------------------------------------------------------------------- */
/* MC-version: the source and the compiled binary report the same version      */
/* -------------------------------------------------------------------------- */

const apiDir = fileURLToPath(new URL("..", import.meta.url));
const rootVersion = (
  JSON.parse(read("../../../package.json")) as { version: string }
).version;

/** The env a boot needs to get to `api.boot` with no sidecar or collector. */
const bootEnv = (): Record<string, string> => ({
  PATH: process.env.PATH ?? "",
  HOME: process.env.HOME ?? "",
  NODE_ENV: "test",
  APP_PORT: "0",
  APP_HOST: "127.0.0.1",
});

/** Starts `command`, resolves with the `api.boot` attributes it prints. */
const bootVersion = async (
  command: string,
  args: string[],
  cwd: string,
): Promise<{ version: unknown; runtime: unknown }> => {
  const child: ChildProcess = spawn(command, args, {
    cwd,
    env: bootEnv(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  child.stdout?.on("data", (chunk) => {
    out += chunk;
  });
  child.stderr?.on("data", (chunk) => {
    out += chunk;
  });
  try {
    const deadline = Date.now() + 30_000;
    for (;;) {
      const line = out.split("\n").find((l) => l.startsWith("[api.boot] "));
      if (line !== undefined) {
        const attributes = JSON.parse(line.slice(line.indexOf(" {") + 1)) as {
          "api.version"?: unknown;
          "api.runtime"?: unknown;
        };
        return {
          version: attributes["api.version"],
          runtime: attributes["api.runtime"],
        };
      }
      if (child.exitCode !== null || Date.now() > deadline) {
        throw new Error(`${command} printed no api.boot line:\n${out}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  } finally {
    if (child.exitCode === null) child.kill("SIGTERM");
  }
};

describe("api.version is the root package.json's version (MC-version)", () => {
  let dir = "";
  let compiled = "";

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "api-compile-"));
    compiled = join(dir, "server");
    const result = spawnSync(
      process.execPath,
      ["compile", "./src/index.ts", "--outfile", compiled],
      { cwd: apiDir, encoding: "utf8" },
    );
    if (result.status !== 0) {
      throw new Error(
        `bun compile failed under bun ${process.versions.bun} (it needs the ` +
          `pinned 1.5.0 or later; 1.4 has no \`compile\`):\n${result.stdout}${result.stderr}`,
      );
    }
  }, 120_000);

  afterAll(() => {
    if (dir !== "") rmSync(dir, { recursive: true, force: true });
  });

  it("from the source, under bun src/index.ts", async () => {
    const boot = await bootVersion(process.execPath, ["src/index.ts"], apiDir);
    expect(boot.version).toBe(rootVersion);
  }, 40_000);

  it("from the compiled binary, run where no package.json can be read", async () => {
    // cwd is the temp dir: nothing beside or above the binary is the repo's
    // package.json, so the version can only have come from the bundle.
    const boot = await bootVersion(compiled, [], dir);
    expect(boot.version).toBe(rootVersion);
    expect(boot.runtime).toMatch(/^bun /);
  }, 40_000);
});
