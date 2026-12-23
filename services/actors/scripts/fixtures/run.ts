/**
 * The TypeScript half of `bun run dev:fixture` (scripts/stack/stack.sh `fixture`). The shell half
 * stops and starts the apps and resets the database; this half knows the registry and talks to
 * Postgres, MinIO and the API. Run under Node 26 with this stack's environment:
 *
 *   node run.ts list [--json]            every fixture with its line (and, with --json, users)
 *   node run.ts today                    CELLAR_FIXTURE_TODAY, checked, or the local date
 *   node run.ts plan <name>              the runs, in order, one per line
 *   node run.ts key <name>               the snapshot key (reads CELLAR_FIXTURE_TODAY)
 *   node run.ts run <name>               spawn each run's stage in order, timing each
 *   node run.ts outbox-mark              the newest outbox seq, taken before the stages run
 *   node run.ts outbox-wait <mark>       until no job after <mark> is due or delivering (bounded)
 *   node run.ts files save|restore <dir> the objects `files` rows name, to or from <dir>
 *   node run.ts export-cast <name> <path> MC-cast, read through the API as each fixture user
 */
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client as MinioClient } from "minio";
import { Client } from "pg";
import { exportCast } from "./export-cast.ts";
import { renewClosing } from "./lib/closing.ts";
import {
  FIXTURES,
  fixtureUsers,
  loadStageInfo,
  resolveRuns,
  stagePath,
  validate,
} from "./registry.ts";
import { snapshotKey } from "./snapshot.ts";

const ACTORS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../..");

function need(name: string): string {
  const v = process.env[name];
  if (v === undefined || v === "") throw new Error(`${name} is not set`);
  return v;
}

const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** The local calendar date, YYYY-MM-DD. */
export function localToday(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** CELLAR_FIXTURE_TODAY checked (ISO date, not later than today), or today. */
export function fixtureToday(
  raw: string | undefined,
  now: Date = new Date(),
): string {
  const today = localToday(now);
  if (raw === undefined || raw === "") return today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(raw))) {
    throw new Error(
      `CELLAR_FIXTURE_TODAY must be an ISO date (YYYY-MM-DD), got "${raw}"`,
    );
  }
  if (raw > today) {
    throw new Error(
      `CELLAR_FIXTURE_TODAY ${raw} is later than today (${today}); refused (plan L21)`,
    );
  }
  return raw;
}

async function list(json: boolean): Promise<void> {
  const problems = validate();
  const rows: { name: string; line: string; users: unknown[] }[] = [];
  for (const f of FIXTURES) {
    let users: unknown[] = [];
    // A fixture whose stage file is missing is reported once, below, from `validate`.
    if (!problems.some((p) => p.startsWith(`${f.name}:`))) {
      try {
        users = await fixtureUsers(f.name);
      } catch (e) {
        process.stderr.write(`WARN ${f.name}: ${(e as Error).message}\n`);
      }
    }
    rows.push({ name: f.name, line: f.line, users });
  }
  if (json) {
    process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`);
  } else {
    const w = Math.max(...rows.map((r) => r.name.length));
    for (const r of rows)
      process.stdout.write(`${r.name.padEnd(w)}  ${r.line}\n`);
  }
  for (const p of problems) process.stderr.write(`WARN ${p}\n`);
}

function run(name: string): void {
  const today = fixtureToday(process.env.CELLAR_FIXTURE_TODAY);
  const runs = resolveRuns(name);
  if (runs.length === 0) {
    process.stderr.write("==> no stages (dev:seed alone)\n");
    return;
  }
  for (const [i, r] of runs.entries()) {
    const file = stagePath(r.stage);
    const args = [file, ...(r.args ?? [])];
    process.stderr.write(
      `==> stage ${i + 1}/${runs.length}: ${r.stage}${r.args?.length ? ` ${r.args.join(" ")}` : ""}\n`,
    );
    const t0 = Date.now();
    const res = spawnSync(process.execPath, args, {
      cwd: ACTORS_DIR,
      stdio: "inherit",
      env: { ...process.env, CELLAR_FIXTURE_TODAY: today },
    });
    const took = Date.now() - t0;
    if (res.error !== undefined) throw res.error;
    if (res.status !== 0) {
      throw new Error(
        `stage ${r.stage} exited ${res.status ?? res.signal} after ${secs(took)}`,
      );
    }
    process.stderr.write(`==> stage ${r.stage} done in ${secs(took)}\n`);
    const timings = process.env.CELLAR_FIXTURE_TIMINGS;
    if (timings !== undefined && timings !== "") {
      appendFileSync(timings, `stage ${r.stage}\t${secs(took)}\n`);
    }
  }
}

async function withDb<T>(fn: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: need("DATABASE_URL") });
  await db.connect();
  try {
    return await fn(db);
  } finally {
    await db.end();
  }
}

/** The newest outbox `seq` now: jobs after it are the ones the fixture's stages enqueued. */
async function outboxMark(): Promise<string> {
  return withDb(async (db) => {
    const { rows } = await db.query<{ seq: string }>(
      "select coalesce(max(seq), 0)::text as seq from outbox",
    );
    return rows[0]?.seq ?? "0";
  });
}

/**
 * Wait until no job the stages enqueued (seq > `after`) is due or delivering. Jobs from before
 * (dev:seed's) are not waited on: dev:seed waits for its own (its starter cellars). A job that has
 * already failed once is not waited on either: with no AI provider reachable (no `ollama serve`),
 * every embedding and review job retries for as long as the outbox keeps it, and the apply would
 * never settle. Every job still retrying or dead is named in a WARN either way.
 */
async function outboxWait(after: string): Promise<void> {
  if (!/^\d+$/.test(after)) throw new Error(`outbox-wait: bad mark "${after}"`);
  const limitMs =
    Number(process.env.CELLAR_FIXTURE_OUTBOX_TIMEOUT ?? "180") * 1000;
  const t0 = Date.now();
  await withDb(async (db) => {
    let quiet = 0;
    let last = "";
    for (;;) {
      const { rows } = await db.query<{
        due: string;
        future: string;
        dead: string;
      }>(
        `select count(*) filter (where status = 'delivering'
                                   or (status = 'pending' and attempts = 0
                                       and run_after <= now())) as due,
                count(*) filter (where status = 'pending' and run_after > now()) as future,
                count(*) filter (where status = 'dead') as dead
           from outbox where seq > $1::bigint`,
        [after],
      );
      const r = rows[0] ?? { due: "0", future: "0", dead: "0" };
      last = `stages' jobs: ${r.due} due, ${r.future} scheduled later, ${r.dead} dead`;
      // Twice in a row, a second apart: a retry flips back to pending between polls.
      quiet = r.due === "0" ? quiet + 1 : 0;
      if (quiet >= 2) {
        process.stderr.write(
          `==> outbox settled after ${secs(Date.now() - t0)}: ${last}\n`,
        );
        const failing = await db.query<{
          job: string;
          status: string;
          before: boolean;
          n: string;
        }>(
          `select target_actor || '.' || method as job, status, seq <= $1::bigint as before,
                  count(*)::text as n
             from outbox
            where status = 'dead' or (status = 'pending' and attempts > 0)
            group by 1, 2, 3 order by 3 desc, 1, 2`,
          [after],
        );
        for (const f of failing.rows) {
          const what =
            f.status === "dead" ? "dead" : "retrying after a failure";
          const known = f.before
            ? " (from before the stages; not waited on)"
            : "";
          process.stderr.write(
            `WARN ${f.n} outbox job(s) ${f.job} ${what}; the fixture holds them unfinished${known}\n`,
          );
        }
        return;
      }
      if (Date.now() - t0 > limitMs) {
        throw new Error(
          `outbox not settled after ${secs(limitMs)} (${last}). Raise CELLAR_FIXTURE_OUTBOX_TIMEOUT, or see the actors log.`,
        );
      }
      await new Promise((res) => setTimeout(res, 1000));
    }
  });
}

function minio(): MinioClient {
  return new MinioClient({
    endPoint: "127.0.0.1",
    port: Number(need("MINIO_PORT")),
    useSSL: false,
    accessKey: need("MINIO_ROOT_USER"),
    secretKey: need("MINIO_ROOT_PASSWORD"),
  });
}

interface FilesManifest {
  objects: { bucket: string; key: string; file: string }[];
}

async function filesSave(dir: string): Promise<void> {
  const rows = await withDb(
    async (db) =>
      (
        await db.query<{ bucket: string; key: string }>(
          "select bucket, key from files order by bucket, key",
        )
      ).rows,
  );
  const mc = minio();
  mkdirSync(join(dir, "objects"), { recursive: true });
  const manifest: FilesManifest = { objects: [] };
  let missing = 0;
  for (const r of rows) {
    const file = `objects/${encodeURIComponent(r.bucket)}/${encodeURIComponent(r.key)}`;
    let stream: NodeJS.ReadableStream;
    try {
      stream = await mc.getObject(r.bucket, r.key);
    } catch {
      // A `files` row whose upload never finished has no object; the app shows it as missing too.
      missing++;
      continue;
    }
    const chunks: Buffer[] = [];
    for await (const c of stream) chunks.push(Buffer.from(c as Buffer));
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), Buffer.concat(chunks));
    manifest.objects.push({ bucket: r.bucket, key: r.key, file });
  }
  writeFileSync(
    join(dir, "files.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  process.stderr.write(
    `==> saved ${manifest.objects.length} object(s)${missing ? `, ${missing} row(s) with no object` : ""}\n`,
  );
}

async function filesRestore(dir: string): Promise<void> {
  const manifest = JSON.parse(
    readFileSync(join(dir, "files.json"), "utf8"),
  ) as FilesManifest;
  const mc = minio();
  for (const o of manifest.objects) {
    await mc.putObject(o.bucket, o.key, readFileSync(join(dir, o.file)));
  }
  process.stderr.write(`==> restored ${manifest.objects.length} object(s)\n`);
  await renewRestored(dir);
}

/** What a snapshot holds that goes out of date (`lib/closing.ts`). */
async function renewRestored(dir: string): Promise<void> {
  const { fixture } = JSON.parse(
    readFileSync(join(dir, "manifest.json"), "utf8"),
  ) as { fixture: string };
  if (!renews(fixture)) return;
  const pg = new Client({ connectionString: need("DATABASE_URL") });
  await pg.connect();
  try {
    const n = await renewClosing((text, values) => pg.query(text, values));
    process.stderr.write(`==> renewed ${n} canning date(s)\n`);
  } finally {
    await pg.end();
  }
}

/** Whether `name` has the stage whose canning dates count from today. */
export const renews = (name: string): boolean =>
  resolveRuns(name).some((r) => r.stage === "where");

async function main(argv: string[]): Promise<void> {
  const [cmd, a, b] = argv;
  switch (cmd) {
    case "list":
      return list(argv.includes("--json"));
    case "today":
      process.stdout.write(
        `${fixtureToday(process.env.CELLAR_FIXTURE_TODAY)}\n`,
      );
      return;
    case "plan": {
      for (const r of resolveRuns(a ?? "")) {
        process.stdout.write(`${[r.stage, ...(r.args ?? [])].join(" ")}\n`);
      }
      return;
    }
    case "key":
      resolveRuns(a ?? "");
      process.stdout.write(
        `${snapshotKey(a ?? "", fixtureToday(process.env.CELLAR_FIXTURE_TODAY))}\n`,
      );
      return;
    case "run":
      return run(a ?? "");
    case "outbox-mark":
      process.stdout.write(`${await outboxMark()}\n`);
      return;
    case "outbox-wait":
      return outboxWait(a ?? "0");
    case "files":
      if (b === undefined) throw new Error("files save|restore <dir>");
      return a === "save"
        ? filesSave(b)
        : a === "restore"
          ? filesRestore(b)
          : Promise.reject(new Error(`files: unknown verb ${a}`));
    case "export-cast": {
      if (a === undefined || b === undefined)
        throw new Error("export-cast <name> <path>");
      const today = fixtureToday(process.env.CELLAR_FIXTURE_TODAY);
      const cast = await exportCast(a, today, await fixtureUsers(a));
      mkdirSync(dirname(b), { recursive: true });
      writeFileSync(b, `${JSON.stringify(cast, null, 2)}\n`);
      process.stderr.write(
        `==> cast written to ${b}: ${Object.entries(cast.counts)
          .filter(([k]) => !k.includes("."))
          .map(([k, v]) => `${v} ${k}`)
          .join(", ")}\n`,
      );
      return;
    }
    case "stage-info":
      process.stdout.write(`${JSON.stringify(await loadStageInfo(a ?? ""))}\n`);
      return;
    default:
      throw new Error(`unknown command "${cmd ?? ""}"`);
  }
}

if (import.meta.main ?? process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e: unknown) => {
    process.stderr.write(`ERROR ${(e as Error).message}\n`);
    process.exit(1);
  });
}
