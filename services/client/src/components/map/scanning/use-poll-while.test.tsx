/**
 * `usePollWhile` keeps its schedule through a poll that fails: a rejected
 * poll is one with no answer, so the next one still runs and the give-up
 * clock (N06a) still ends the loop. Before, one rejection ended the loop
 * there — no more polls and never a give-up, so the screen sat on "reading"
 * with no "Check again".
 */
import { jest } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof document === "undefined") GlobalRegistrator.register();
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { usePollWhile } = await import("./use-poll-while");
const { pollDelayMs } = await import("./scan-progress");

let root: import("react-dom/client").Root | null = null;

const Probe = ({ poll }: { poll: () => unknown }) => {
  usePollWhile(true, poll);
  return null;
};

/** Run the next poll's timer, then let its promise settle. */
const nextPoll = async (attempt: number) => {
  await act(async () => {
    jest.advanceTimersByTime(pollDelayMs(attempt));
    await Promise.resolve();
    await Promise.resolve();
  });
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  jest.useRealTimers();
});

describe("usePollWhile", () => {
  test("a rejected poll does not end the loop", async () => {
    let calls = 0;
    const poll = () => {
      calls += 1;
      return calls === 1
        ? Promise.reject(new Error("network down"))
        : Promise.resolve();
    };
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root?.render(<Probe poll={poll} />));

    await nextPoll(0);
    assert.equal(calls, 1);
    await nextPoll(1);
    assert.equal(calls, 2, "the poll after a failed one still runs");
  });
});
