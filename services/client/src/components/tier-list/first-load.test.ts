/**
 * perf-1202 P6: what a route's first load may not carry. Walks the static
 * (non-type) imports from each route's page and layout, through `@/` and
 * relative paths, and fails if one reaches a package that should only ever
 * arrive on demand (`import()`, `next/dynamic`, `React.lazy`):
 *
 * - maplibre and dnd-kit, off tier-list detail (the heatmap and the drag
 *   board load on demand);
 * - Lexical, off the cellar-items and item routes (the editor loads on
 *   demand, and reviews display without it).
 *
 * Dynamic imports are not followed, which is the point: they become their
 * own chunks. The client build's own first-load numbers are in the PR.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, test } from "node:test";

const SRC = resolve(import.meta.dirname, "../..");
const APP = join(SRC, "app/(authenticated)");

const STATIC_IMPORT =
  /^\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm;

const resolveLocal = (from: string, spec: string): string | null => {
  const base = spec.startsWith("@/")
    ? join(SRC, spec.slice(2))
    : spec.startsWith(".")
      ? resolve(dirname(from), spec)
      : null;
  if (base === null) return null;
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, "index.ts"),
    join(base, "index.tsx"),
  ]) {
    if (/\.(ts|tsx)$/.test(candidate) && existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
};

/** Every bare package a file reaches statically, with one path to it. */
function packagesReached(entries: string[]): Map<string, string[]> {
  const reached = new Map<string, string[]>();
  const seen = new Set<string>();
  const queue: { file: string; path: string[] }[] = entries.map((file) => ({
    file,
    path: [file.slice(SRC.length + 1)],
  }));
  while (queue.length > 0) {
    const next = queue.shift();
    if (next === undefined) break;
    if (seen.has(next.file)) continue;
    seen.add(next.file);
    const source = readFileSync(next.file, "utf8");
    for (const match of source.matchAll(STATIC_IMPORT)) {
      const spec = match[1] ?? "";
      const local = resolveLocal(next.file, spec);
      if (local !== null) {
        queue.push({
          file: local,
          path: [...next.path, local.slice(SRC.length + 1)],
        });
      } else if (!spec.startsWith(".") && !spec.startsWith("@/")) {
        if (!reached.has(spec)) reached.set(spec, next.path);
      }
    }
  }
  return reached;
}

const routeFiles = (dir: string): string[] =>
  ["page.tsx", "layout.tsx"]
    .map((name) => join(dir, name))
    .filter((file) => existsSync(file));

const offenders = (entries: string[], banned: RegExp): string[] =>
  [...packagesReached(entries)]
    .filter(([pkg]) => banned.test(pkg))
    .map(([pkg, path]) => `${pkg} via ${path.join(" → ")}`);

describe("first load (perf-1202 P6)", () => {
  test("tier-list detail: no maplibre, no dnd-kit", () => {
    const found = offenders(
      routeFiles(join(APP, "tier-lists/[tierListId]")),
      /^(maplibre-gl|@dnd-kit\/)/,
    );
    assert.deepEqual(found, []);
  });

  test("cellar items and an item page: no Lexical", () => {
    const found = offenders(
      [
        ...routeFiles(join(APP, "cellars/[cellarId]/items")),
        ...routeFiles(join(APP, "wines/[itemId]")),
      ],
      /^(lexical|@lexical\/)/,
    );
    assert.deepEqual(found, []);
  });

  test("the walk does see a package a page reaches", () => {
    // Guards the walker itself: tier-list detail draws with motion.
    const reached = packagesReached(
      routeFiles(join(APP, "tier-lists/[tierListId]")),
    );
    assert.ok(reached.has("motion/react"));
    assert.ok(reached.has("react"));
  });
});
