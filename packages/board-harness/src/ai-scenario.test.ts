import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  aiScenarioNames,
  clearAiScenario,
  currentAiScenario,
  writeAiScenario,
} from "./ai-scenario.ts";

describe("ai scenario (L74)", () => {
  it("names the provider's checked-in scenarios, the capture strip's among them", () => {
    const names = aiScenarioNames();
    for (const n of [
      "sure",
      "add-new",
      "needs-you",
      "ask-kind",
      "bad-photo",
      "queue",
    ])
      assert.ok(names.includes(n), n);
  });

  it("writes the scenario with a fresh stamp each time, and clears it", () => {
    const file = join(
      mkdtempSync(join(tmpdir(), "ai-scenario-")),
      "x",
      "s.json",
    );
    assert.equal(currentAiScenario(file), null);
    writeAiScenario("queue", file);
    const first = readFileSync(file, "utf8");
    assert.equal(currentAiScenario(file), "queue");
    writeAiScenario("queue", file);
    // The provider restarts a listed answer when the file changes.
    assert.notEqual(readFileSync(file, "utf8"), first);
    clearAiScenario(file);
    assert.equal(currentAiScenario(file), null);
    clearAiScenario(file);
  });
});
