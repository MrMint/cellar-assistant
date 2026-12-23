/**
 * Every stage (MC-stage) exports a `stage` whose name is its file stem, and importing it writes
 * nothing: its body sits behind a main guard.
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { StageInfo } from "../types.ts";

const DIR = fileURLToPath(new URL("./", import.meta.url));
const files = readdirSync(DIR).filter(
  (f) => f.endsWith(".ts") && !f.endsWith(".test.ts"),
);

describe("stages", () => {
  it("are the ones listed here", () => {
    expect(files.sort()).toEqual(
      [
        "batch.ts",
        "demo.ts",
        "drafts.ts",
        "empty-cellar.ts",
        "flavour.ts",
        "many-drafts.ts",
        "many-import.ts",
        "tonight.ts",
        "where.ts",
        "recast.ts",
        "scale.ts",
      ].sort(),
    );
  });
  for (const f of files) {
    it(`${f} exports its stage and runs only under a main guard`, async () => {
      const text = readFileSync(`${DIR}${f}`, "utf8");
      expect(text).toMatch(/\nif \(import\.meta\.main\) await /);
      const mod = (await import(new URL(f, import.meta.url).href)) as {
        stage: StageInfo;
      };
      expect(mod.stage.name).toBe(f.replace(/\.ts$/, ""));
      expect(mod.stage.line).not.toBe("");
      expect(mod.stage.users.length).toBeGreaterThan(0);
    });
  }
});
