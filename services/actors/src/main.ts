/**
 * The entry point of the actors image's one binary, `/app/server`
 * (`services/actors/Dockerfile` compiles this file and nothing else).
 *
 *   /app/server                     the actor host (`./index.ts`), as always
 *   /app/server migrate [--status]  db:migrate (packages/db/src/migrate/cli.ts)
 *   /app/server operator <command>  the runbook's operator (scripts/operator.ts)
 *   /app/server rotate-jwks <cmd>   JWKS rotation (./auth/rotate-jwks.ts)
 *
 * One binary rather than one per tool because each `bun compile` output embeds
 * the whole Bun runtime: four binaries made the image 958 MB against 770 MB
 * before bun15 (F-12, FR-6).
 *
 * The first argument picks a module, and only that module is imported. Every
 * import here is dynamic on purpose: `./index.ts` boots the host at its top
 * level (config, `bootPreflight`, the listening socket), so a static import of
 * it would boot the host under `migrate` too; and a tool imported by the host
 * path could run its `main`. A tool is called through its exported runner with
 * the arguments after the subcommand, so its output and exit statuses are the
 * ones it has from a checkout. Anything else as the first argument (or none)
 * boots the host, which reads no arguments.
 *
 * Dev runs the host's source directly (`bun src/index.ts`, L5), and each tool
 * from its own file; this dispatcher is the image's only.
 */

type Tool = {
  readonly run: () => Promise<(argv: readonly string[]) => Promise<number>>;
  /**
   * `exit`: `process.exit(status)` once the runner returns, as `migrate` and
   * `operator` always have. `exitCode`: set the status and let the process
   * end by itself, as `rotate-jwks` always has (it closes its pool first).
   */
  readonly end: "exit" | "exitCode";
};

const TOOLS: Readonly<Record<string, Tool>> = {
  migrate: {
    run: async () =>
      (await import("../../../packages/db/src/migrate/cli.ts")).runMigrateCli,
    end: "exit",
  },
  operator: {
    run: async () => (await import("../scripts/operator.ts")).runOperatorCli,
    end: "exit",
  },
  "rotate-jwks": {
    run: async () => (await import("./auth/rotate-jwks.ts")).runRotateJwksCli,
    end: "exitCode",
  },
};

const subcommand = process.argv[2];
const tool =
  subcommand !== undefined && Object.hasOwn(TOOLS, subcommand)
    ? TOOLS[subcommand]
    : undefined;

if (tool === undefined) {
  await import("./index.ts");
} else {
  const run = await tool.run();
  const status = await run(process.argv.slice(3));
  if (tool.end === "exit") process.exit(status);
  process.exitCode = status;
}
