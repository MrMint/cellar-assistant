#!/bin/sh
#
# SessionStart: keep the primary checkout on origin/main, and say so when a checkout is far behind.
#
# A session loads its agent roles, hooks, skills, CLAUDE.md and AGENTS.md once, at start, and the
# desktop app starts every session in the PRIMARY checkout, worktree sessions included: it moves a
# session into its worktree only after that load. So the primary's `.claude/` is what every session
# gets. Nothing else moves the primary forward, because all the work happens in worktrees.
# Measured 2026-11-22: the primary sat 109 commits behind with none of the build roles. Measured
# 2026-12-09: 1434 behind, so the 5C lead had no `board-editor` and 5B's role definitions, even
# when it was started on a worktree cut from the latest main.
#
# What it does:
#   1. Finds the primary checkout (the parent of the shared git dir), wherever the session runs.
#   2. If the primary is on `main`, fetches origin's main (bounded, no prompts) and fast-forwards it
#      with `git merge --ff-only`. Git refuses when a local edit or untracked file would be
#      overwritten, or when main has diverged; the hook then says why and leaves the tree alone.
#      It never resets, stashes, cleans or rebases.
#   3. Says what it did. Roles are loaded before this hook runs, so a session that fast-forwarded
#      `.claude/` is told its own roles are the old ones.
#   4. If the session's own checkout (a worktree, from the CLI) is more than BEHIND commits behind,
#      says so, as before.
#
# Set CLAUDE_FRESHNESS_NO_FF=1 to skip the fetch and the fast-forward (step 2).
# Best effort by construction: every branch exits 0, and a session never fails to start over it.
set -u

BEHIND=20
FETCH_SECONDS=12
ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"

git -C "$ROOT" rev-parse --git-dir >/dev/null 2>&1 || exit 0
common="$(git -C "$ROOT" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)" || exit 0
PRIMARY="$(dirname "$common")"

# The fetch runs under a watchdog so a hung network cannot hold the session start.
# Git removes its lock files on SIGTERM.
bounded_fetch() {
    GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND="${GIT_SSH_COMMAND:-ssh} -o BatchMode=yes -o ConnectTimeout=8" \
        git -C "$PRIMARY" fetch --quiet --no-tags origin main >/dev/null 2>&1 &
    fpid=$!
    (
        trap 'kill "$s" 2>/dev/null; exit 0' TERM
        sleep "$FETCH_SECONDS" &
        s=$!
        wait "$s" && kill "$fpid" 2>/dev/null
    ) >/dev/null 2>&1 &
    wpid=$!
    wait "$fpid" 2>/dev/null
    frc=$?
    kill "$wpid" 2>/dev/null
    wait "$wpid" 2>/dev/null
    return "$frc"
}

fast_forward_primary() {
    [ "${CLAUDE_FRESHNESS_NO_FF:-}" = "1" ] && return 0
    [ -d "$PRIMARY/.git" ] || return 0
    branch="$(git -C "$PRIMARY" symbolic-ref --short -q HEAD 2>/dev/null)"
    if [ "$branch" != "main" ]; then
        n="$(git -C "$PRIMARY" rev-list --count HEAD..origin/main 2>/dev/null || echo 0)"
        [ "$n" -gt "$BEHIND" ] 2>/dev/null &&
            echo "The primary checkout ($PRIMARY) is on '${branch:-a detached HEAD}', not main, and $n commits behind origin/main, so it was not fast-forwarded. Sessions load their roles and hooks from it."
        return 0
    fi

    bounded_fetch || fetched="no"
    git -C "$PRIMARY" rev-parse --verify -q origin/main >/dev/null 2>&1 || return 0
    old="$(git -C "$PRIMARY" rev-parse HEAD)"
    n="$(git -C "$PRIMARY" rev-list --count HEAD..origin/main 2>/dev/null || echo 0)"
    [ "$n" -gt 0 ] 2>/dev/null || return 0

    if out="$(git -C "$PRIMARY" merge --ff-only --quiet origin/main 2>&1)"; then
        new="$(git -C "$PRIMARY" rev-parse --short HEAD)"
        msg="Fast-forwarded the primary checkout ($PRIMARY) $n commits to origin/main $new."
        git -C "$PRIMARY" diff --quiet "$old" HEAD -- bun.lock 2>/dev/null ||
            msg="$msg bun.lock changed: run \`bun install\` there before running anything in it."
        git -C "$PRIMARY" diff --quiet "$old" HEAD -- .claude CLAUDE.md AGENTS.md 2>/dev/null ||
            msg="$msg Its .claude/, CLAUDE.md or AGENTS.md changed, and this session loaded them before the fast-forward: start a new session to get the current roles and hooks."
        echo "$msg"
    else
        reason="$(printf '%s' "$out" | head -n 3 | tr '\n' ' ')"
        echo "The primary checkout ($PRIMARY) is $n commits behind origin/main${fetched:+ (as of the last fetch; this one failed)}, and the fast-forward was refused, so nothing was changed: $reason Sessions load their roles and hooks from it; fix the cause and run \`git -C $PRIMARY merge --ff-only origin/main\`."
    fi
}

fast_forward_primary

# The session's own checkout, when it is not the primary (a CLI session started in a worktree).
if [ "$(cd "$ROOT" 2>/dev/null && pwd -P)" != "$(cd "$PRIMARY" 2>/dev/null && pwd -P)" ]; then
    git -C "$ROOT" rev-parse --verify -q origin/main >/dev/null 2>&1 || exit 0
    n="$(git -C "$ROOT" rev-list --count HEAD..origin/main 2>/dev/null || echo 0)"
    [ "$n" -gt "$BEHIND" ] 2>/dev/null &&
        echo "This checkout is $n commits behind origin/main (as of the last fetch). Its agent roles, hooks and AGENTS.md may be stale, so a multi-agent build should start its lead from a worktree cut from origin/main (.claude/skills/multi-agent-build)."
fi
exit 0
