/**
 * `scripts/set-files-origin.mjs`, which points the prebuilt client image at its
 * container's MinIO. If it goes wrong, nothing logs: the page loads and the
 * browser refuses every upload. Runs against a small fake `.next`.
 */
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  BUILT_ORIGIN,
  setFilesOrigin,
} from "../../../scripts/set-files-origin.mjs";

const WANTED = "http://localhost:9555";
let dist: string;

const put = (path: string, text: string) =>
  writeFileSync(join(dist, path), text);
const get = (path: string) => readFileSync(join(dist, path), "utf8");

beforeEach(() => {
  dist = mkdtempSync(join(tmpdir(), "files-origin-"));
  mkdirSync(join(dist, "static/chunks"), { recursive: true });
  put(
    "routes-manifest.json",
    `{"value":"connect-src 'self' ${BUILT_ORIGIN}; frame-ancestors 'none'"}`,
  );
  put("static/chunks/a.js", `let o="${BUILT_ORIGIN}",p="${BUILT_ORIGIN}0"`);
  put("static/chunks/b.js", "let x=1");
});

afterEach(() => rmSync(dist, { recursive: true, force: true }));

test("swaps the exact origin in the policy and the bundle, and nothing else", () => {
  assert.equal(setFilesOrigin(dist, WANTED), 2);
  assert.equal(
    get("routes-manifest.json"),
    `{"value":"connect-src 'self' ${WANTED}; frame-ancestors 'none'"}`,
  );
  // `:91000` starts with `:9100` and is a different port.
  assert.equal(
    get("static/chunks/a.js"),
    `let o="${WANTED}",p="${BUILT_ORIGIN}0"`,
  );
  assert.equal(get("static/chunks/b.js"), "let x=1");
});

test("a restart, and the default origin, change nothing", () => {
  assert.equal(setFilesOrigin(dist, BUILT_ORIGIN), 0);
  setFilesOrigin(dist, WANTED);
  assert.equal(setFilesOrigin(dist, WANTED), 0);
});

test("refuses anything that would widen the policy", () => {
  for (const value of [
    "",
    "*",
    "http://localhost:*",
    "https://files.example.com",
    "http://localhost:9555/",
    "http://localhost:9555; script-src *",
    "http://localhost.example.com:9555",
  ]) {
    assert.throws(
      () => setFilesOrigin(dist, value),
      /must be a loopback origin/,
    );
  }
  assert.ok(get("routes-manifest.json").includes(BUILT_ORIGIN));
});

test("refuses to start when the policy names some other origin", () => {
  setFilesOrigin(dist, WANTED);
  assert.throws(
    () => setFilesOrigin(dist, "http://localhost:9777"),
    /Recreate the container/,
  );
});

test("the image builds for BUILT_ORIGIN and runs the script before the server", () => {
  const dockerfile = readFileSync(
    fileURLToPath(new URL("../../../Dockerfile", import.meta.url)),
    "utf8",
  );
  const origins = [
    ...dockerfile.matchAll(/^(?:ARG|ENV) FILES_S3_PUBLIC_URL=(.*)$/gm),
  ].map((match) => match[1]);
  assert.deepEqual(origins, [BUILT_ORIGIN, BUILT_ORIGIN]);
  assert.match(dockerfile, /^ENTRYPOINT .*set-files-origin\.mjs && exec/m);
});
