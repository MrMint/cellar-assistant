/**
 * H5-202: a +1's close carries the reopen count the page knew, so the server
 * can tell a close sent before a `reopenDraft` (late) from one sent after.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { sendClose } from "./closeOnboarding";

/**
 * A server holding one draft: `reopenDraft` moves the count on, and a close
 * carrying an older count leaves the draft as it is (closeAsMatched's rule).
 */
const server = () => {
  const state = { status: "NEEDS_DETAILS", reopenCount: 0 };
  const sent: Record<string, unknown>[] = [];
  const client = {
    mutation: (_doc: unknown, variables: Record<string, unknown>) => ({
      toPromise: async () => {
        sent.push(variables);
        const expected = variables.expectedReopenCount;
        const late =
          typeof expected === "number" && expected !== state.reopenCount;
        if (!late) state.status = "MATCHED";
        return {
          data: {
            closeItemOnboarding: {
              __typename: "ItemOnboarding",
              id: variables.onboardingId,
              status: state.status,
              reopenCount: state.reopenCount,
            },
          },
        };
      },
    }),
  } as never;
  const reopen = () => {
    state.status = "NEEDS_DETAILS";
    state.reopenCount += 1;
  };
  return { state, sent, client, reopen };
};

describe("sendClose (H5-202)", () => {
  test("sends the count it was given", async () => {
    const { sent, client } = server();
    assert.equal(await sendClose(client, "draft-1", 0), true);
    assert.deepEqual(sent, [
      { onboardingId: "draft-1", expectedReopenCount: 0 },
    ]);
  });

  test("a close decided before a reopen elsewhere cannot re-close the draft", async () => {
    const { state, client, reopen } = server();
    // Another tab's Undo reopens the draft before this page's close lands.
    reopen();
    await sendClose(client, "draft-1", 0);
    assert.equal(state.status, "NEEDS_DETAILS");
    // A close that saw the reopen still closes.
    await sendClose(client, "draft-1", 1);
    assert.equal(state.status, "MATCHED");
  });

  test("with no count it sends none: the close is unconditional", async () => {
    const { sent, client } = server();
    await sendClose(client, "draft-1");
    assert.deepEqual(sent, [{ onboardingId: "draft-1" }]);
  });
});
