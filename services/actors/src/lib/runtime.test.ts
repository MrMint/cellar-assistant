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
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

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
  expect(instructions, "/app/server is compiled from src/index.ts").toMatch(
    /bun compile services\/actors\/src\/index\.ts --outfile \/out\/server/,
  );
  for (const tool of ["migrate", "operator", "rotate-jwks"]) {
    expect(instructions, `the image ships /app/${tool}`).toMatch(
      new RegExp(`bun compile \\S+ --outfile /out/${tool}\\b`),
    );
  }
  expect(instructions).toMatch(/^ENV MIGRATIONS_DIR=\/app\/migrations$/m);
  // The runtime stage has no bun binary to run source with.
  const runtime = instructions.slice(instructions.lastIndexOf("\nFROM "));
  expect(runtime).not.toMatch(/\/usr\/local\/bin\/bun|COPY services\//);
});
