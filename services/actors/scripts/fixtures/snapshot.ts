/**
 * The snapshot key for one fixture apply: a hash of everything that decides what the fixture
 * writes, so a snapshot is reused only when re-running the stages would make the same data.
 *
 * In it: the fixture name, `CELLAR_FIXTURE_TODAY`, every file under `scripts/fixtures/` (tests
 * and the README aside), `scripts/demo-seed*.ts`, `scripts/seed.ts`,
 * `scripts/seed-accounts.ts`, `scripts/reference-data.json` and the migration ledger head (the
 * newest entry under `packages/db/migrations`).
 *
 * NOT in it: `services/actors/src`. A change to how the app writes (an actor's defaults, a
 * trigger) does not invalidate a snapshot; apply with `--rebuild` after one. The README says so.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

export interface KeyRoots {
  /** `services/actors/scripts` */
  readonly scriptsDir: string;
  /** `packages/db/migrations` */
  readonly migrationsDir: string;
}

export const DEFAULT_ROOTS: KeyRoots = {
  scriptsDir: join(HERE, ".."),
  migrationsDir: join(HERE, "../../../../packages/db/migrations"),
};

const SKIP = (name: string) =>
  name.endsWith(".test.ts") ||
  name === "README.md" ||
  name === "node_modules" ||
  name.startsWith(".");

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir).sort()) {
    if (SKIP(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
}

/** The files the key hashes, sorted, as absolute paths. */
export function keyFiles(roots: KeyRoots = DEFAULT_ROOTS): string[] {
  const files: string[] = [];
  walk(join(roots.scriptsDir, "fixtures"), files);
  for (const name of readdirSync(roots.scriptsDir).sort()) {
    if (
      (name.startsWith("demo-seed") && name.endsWith(".ts")) ||
      name === "seed.ts" ||
      name === "seed-accounts.ts" ||
      name === "reference-data.json"
    ) {
      files.push(join(roots.scriptsDir, name));
    }
  }
  return files;
}

/** The newest migration's name: the ledger head this tree migrates to. */
export function ledgerHead(roots: KeyRoots = DEFAULT_ROOTS): string {
  const names = readdirSync(roots.migrationsDir)
    .filter((n) => /^\d{14}_/.test(n))
    .sort();
  return names.at(-1) ?? "";
}

export function snapshotKey(
  fixture: string,
  today: string,
  roots: KeyRoots = DEFAULT_ROOTS,
): string {
  const h = createHash("sha256");
  h.update(
    `fixture\0${fixture}\0today\0${today}\0ledger\0${ledgerHead(roots)}\0`,
  );
  for (const f of keyFiles(roots)) {
    h.update(`${relative(roots.scriptsDir, f)}\0`);
    h.update(readFileSync(f));
    h.update("\0");
  }
  return h.digest("hex").slice(0, 16);
}
