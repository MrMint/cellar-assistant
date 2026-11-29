/**
 * Cache Components · no route segment config, and no blocking root layout.
 *
 * `cacheComponents: true` (next.config.mjs) prerenders a static shell for
 * every route and streams the request-time parts behind Suspense. It does not
 * allow the old segment config: `dynamic`, `revalidate`, `fetchCache`,
 * `dynamicParams` and `runtime` fail the build (bundled docs:
 * 02-guides/migrating-to-cache-components.md). Every page here used to export
 * `dynamic = "force-dynamic"`; data is now uncached by default, and the
 * invariant is that no route file exports any of them.
 *
 * Read from source, so it fails in the unit run rather than ten minutes into
 * an image build. A second rule keeps the shell static: the root and
 * `(authenticated)` layouts read no cookie, header or session at their top
 * level (the session streams in `ViewerGate`, inside Suspense).
 *
 *   bun run --filter @cellar-assistant/client test
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, test } from "node:test";
import { CLIENT_ROOT } from "./ui-platform";

const APP = join(CLIENT_ROOT, "src", "app");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

const rel = (path: string) => relative(CLIENT_ROOT, path).split(sep).join("/");

/** Every file Next reads segment config from: pages, layouts, routes, images. */
const ROUTE_FILE =
  /(?:^|\/)(?:page|layout|default|template|route|loading|not-found|error|opengraph-image|twitter-image|icon|apple-icon|sitemap)\.(?:tsx?|jsx?)$/;

const SEGMENT_CONFIG =
  /^export\s+const\s+(dynamic|revalidate|fetchCache|dynamicParams|runtime|experimental_ppr)\b/m;

const routeFiles = walk(APP)
  .map(rel)
  .filter((path) => ROUTE_FILE.test(path) && !/\.test\./.test(path));

describe("Cache Components segment config", () => {
  test("the app has route files to check", () => {
    assert.ok(routeFiles.length > 70, `found ${routeFiles.length}`);
  });

  test("no route file exports segment config Cache Components refuses", () => {
    const offenders = routeFiles.flatMap((path) => {
      const match = SEGMENT_CONFIG.exec(
        readFileSync(join(CLIENT_ROOT, path), "utf8"),
      );
      return match === null ? [] : [`${path}: export const ${match[1]}`];
    });
    assert.deepEqual(offenders, []);
  });

  test("the root and signed-in layouts read nothing from the request", () => {
    for (const path of [
      "src/app/layout.tsx",
      "src/app/(authenticated)/layout.tsx",
    ]) {
      const source = readFileSync(join(CLIENT_ROOT, path), "utf8");
      assert.doesNotMatch(
        source,
        /from "next\/headers"/,
        `${path} imports next/headers`,
      );
      // The layout component itself is sync: no top-level await.
      assert.match(
        source,
        /^export default function \w+Layout\(/m,
        `${path}'s default export is not a plain (non-async) function`,
      );
    }
  });

  test("`instant = false` sits only on the three segments that need it, never the root", () => {
    const opted = routeFiles.filter((path) =>
      /^export\s+const\s+instant\s*=\s*false\b/m.test(
        readFileSync(join(CLIENT_ROOT, path), "utf8"),
      ),
    );
    assert.deepEqual(opted.sort(), [
      "src/app/(authenticated)/layout.tsx",
      "src/app/invite/[token]/page.tsx",
      "src/app/share/layout.tsx",
    ]);
  });
});
