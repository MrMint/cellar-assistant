#!/usr/bin/env node
/**
 * Point an already-built `.next` at this container's file host.
 *
 * `next build` writes the file host (`fileOrigins` in next.config.mjs) into the
 * CSP in `routes-manifest.json` and, as `NEXT_PUBLIC_FILE_ORIGINS`, into the
 * browser bundle. Each worktree's MinIO has a port of its own, so building with
 * that port gave each worktree a different `.next`: a full compile and hundreds
 * of MB of image for one number. The image is therefore built once, for
 * {@link BUILT_ORIGIN}, and its entrypoint runs this before the server starts.
 *
 * It replaces that exact origin with one other exact origin. The policy gets no
 * wider: a value that is not a loopback origin is refused, which also keeps this
 * local-only (production is built by Vercel and never runs this file). It exits
 * non-zero rather than start a server whose CSP would block every upload, a
 * failure no log would show.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** What services/client/Dockerfile's build stage builds for. Keep the two equal. */
export const BUILT_ORIGIN = "http://localhost:9100";

const LOOPBACK_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}$/;
const MANIFEST = "routes-manifest.json";

/**
 * Replace `from` with `to`, except where a digit follows: `:9100` is also the
 * start of `:91000`, a different port. Plain string search, not a pattern built
 * from the value, so no character in it can match more than itself.
 */
const swap = (text, from, to) =>
  text
    .split(from)
    .reduce((done, rest) => done + (/^\d/.test(rest) ? from : to) + rest);

const names = (text, origin) => swap(text, origin, "") !== text;

/**
 * Rewrite `distDir` for `wanted`; returns how many files changed. The manifest
 * is written last, so a run cut short is repeated in full by the next one.
 */
export const setFilesOrigin = (distDir, wanted) => {
  if (!LOOPBACK_ORIGIN.test(wanted)) {
    throw new Error(
      `FILES_S3_PUBLIC_URL must be a loopback origin such as ${BUILT_ORIGIN} (no path, no trailing slash); got ${JSON.stringify(wanted)}`,
    );
  }
  const manifest = join(distDir, MANIFEST);
  const policy = readFileSync(manifest, "utf8");
  if (names(policy, wanted)) return 0;
  if (!names(policy, BUILT_ORIGIN)) {
    throw new Error(
      `${manifest} names neither ${BUILT_ORIGIN} nor ${wanted}, so its CSP would block every upload. Recreate the container from a fresh image.`,
    );
  }

  const files = readdirSync(distDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(js|json|html|rsc)$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => path !== manifest);
  let changed = 0;
  for (const path of [...files, manifest]) {
    const before = readFileSync(path, "utf8");
    const after = swap(before, BUILT_ORIGIN, wanted);
    if (after === before) continue;
    writeFileSync(path, after);
    changed += 1;
  }
  return changed;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const wanted = process.env.FILES_S3_PUBLIC_URL ?? BUILT_ORIGIN;
  try {
    const changed = setFilesOrigin(
      fileURLToPath(new URL("../.next", import.meta.url)),
      wanted,
    );
    if (changed > 0) console.log(`[files-origin] ${wanted} (${changed} files)`);
  } catch (error) {
    console.error(`[files-origin] ${error.message}`);
    process.exit(1);
  }
}
