// Tests for the spawn guard against this repo's own roles: `bun run test:harness` (node --test).
// The guard's unit tests live in hooks.test.mjs; these pin the board roles, whose definitions the
// boards-as-spec process (.claude/skills/multi-agent-build/boards.md) depends on.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import * as spawnGuard from "./agent-spawn-guard.mjs";

const AGENTS = join(fileURLToPath(new URL(".", import.meta.url)), "..", "agents");

describe("agent-spawn-guard and board-editor", () => {
    const agents = spawnGuard.projectAgents(AGENTS);

    it("board-editor is a role: it sets model, effort and maxTurns", () => {
        const fm = agents.get("board-editor");
        assert.ok(fm, "board-editor.md exists with a name");
        assert.ok(spawnGuard.isRoled(fm));
        assert.equal(fm.model, "opus");
        assert.equal(fm.effort, "medium");
        assert.ok(Number(fm.maxTurns) > 0);
    });

    it("lets board-editor through, and names it in a refusal's role list", () => {
        assert.equal(spawnGuard.refusal("Agent", { subagent_type: "board-editor" }, agents), null);
        const r = spawnGuard.refusal("Agent", { subagent_type: "general-purpose" }, agents) ?? "";
        assert.match(r, /- board-editor \(opus, medium\): Extends or redraws design boards/);
    });
});
