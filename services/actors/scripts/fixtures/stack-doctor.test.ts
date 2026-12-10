/**
 * H5-87 HF-3: `stack.sh doctor` knows `AI_PROVIDER=fixture` (L74), the provider the board and
 * walk lanes boot with, instead of warning that it is not one this repo knows. Runs the doctor's
 * AI section alone, cut out of stack.sh, with its print helpers stubbed.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const STACK_SH = fileURLToPath(
  new URL("../../../../scripts/stack/stack.sh", import.meta.url),
);

function doctorAi(provider: string): string {
  const src = readFileSync(STACK_SH, "utf8");
  const start = src.indexOf("doctor_ai() {");
  const end = src.indexOf("\n}\n", start);
  expect(start, "doctor_ai in stack.sh").toBeGreaterThan(-1);
  const script = [
    'd_section() { echo "== $*"; }',
    'd_ok() { echo "OK $*"; }',
    'd_warn() { echo "WARN $*"; }',
    'd_fail() { echo "FAIL $*"; }',
    'd_info() { echo "INFO $*"; }',
    'd_hint() { echo "HINT $*"; }',
    'd_cont() { echo "  $*"; }',
    'env_value() { echo "$2"; }',
    "doctor_image_embeddings() { :; }",
    src.slice(start, end + 2),
    "doctor_ai",
  ].join("\n");
  const res = spawnSync("bash", ["-c", script], {
    env: { PATH: process.env.PATH ?? "", AI_PROVIDER: provider },
    encoding: "utf8",
  });
  expect(res.status, res.stderr).toBe(0);
  return res.stdout;
}

describe("stack.sh doctor, AI provider", () => {
  it("passes AI_PROVIDER=fixture as configured, with no warning", () => {
    const out = doctorAi("fixture");
    expect(out).toMatch(/^OK configured: AI_PROVIDER=fixture/m);
    expect(out).not.toMatch(/^(WARN|FAIL)/m);
  });

  it("still warns on a provider it does not know", () => {
    expect(doctorAi("nonsense")).toMatch(
      /^WARN AI_PROVIDER="nonsense" is not one/m,
    );
  });
});
