/**
 * Undo on +1 (Capture-Place): it removes the bottle that +1 just added, and
 * never another cellar item — not an earlier bottle of the same drink, not
 * one in another cellar.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { closeSettled, sendClose } from "./actors/closeOnboarding";
import {
  type FiledBottle,
  filedBottleOf,
  type RemoveFromCellar,
  type ReopenDraft,
  undoFiledBottle,
  undoFinish,
  undoLanding,
} from "./undo-file";

const stub = (answerId?: string) => {
  const sent: { cellarId: string; cellarItemId: string }[] = [];
  const remove: RemoveFromCellar = async (variables) => {
    sent.push({ ...variables });
    return {
      data: {
        removeItemFromCellar: {
          __typename: "RemovedCellarItem",
          id: answerId ?? variables.cellarItemId,
        },
      } as never,
    };
  };
  return { remove, sent };
};

describe("undoFiledBottle", () => {
  test("removes only the bottle +1 just added", async () => {
    const { remove, sent } = stub();
    // Two runs in one session: an earlier bottle, then this +1.
    const earlier = filedBottleOf({
      cellarId: "cellar-mine",
      cellarItemId: "bottle-earlier",
    });
    const justAdded = filedBottleOf({
      cellarId: "cellar-mine",
      cellarItemId: "bottle-just-added",
    });
    assert.ok(earlier !== undefined && justAdded !== undefined);
    await undoFiledBottle(remove, justAdded);
    assert.deepEqual(sent, [
      { cellarId: "cellar-mine", cellarItemId: "bottle-just-added" },
    ]);
  });

  test("an answer naming any other bottle is not a success", async () => {
    const { remove } = stub("bottle-earlier");
    const filed: FiledBottle = {
      cellarId: "cellar-mine",
      cellarItemId: "bottle-just-added",
    };
    await assert.rejects(undoFiledBottle(remove, filed));
  });

  test("a refusal is an error, never taken back", async () => {
    const remove: RemoveFromCellar = async () => ({
      data: {
        removeItemFromCellar: {
          __typename: "NotFoundError",
          code: "NOT_FOUND",
          reason: null,
          retryAt: null,
          message: "cellar item not found",
        },
      } as never,
    });
    await assert.rejects(
      undoFiledBottle(remove, { cellarId: "c", cellarItemId: "b" }),
      /not found/,
    );
  });
});

describe("undoFinish (F-209: a finished To finish draft)", () => {
  const reopenStub = (typename = "ItemOnboarding") => {
    const sent: string[] = [];
    const reopen: ReopenDraft = async ({ onboardingId }) => {
      sent.push(String(onboardingId));
      return {
        data: {
          reopenDraft:
            typename === "ItemOnboarding"
              ? {
                  __typename: "ItemOnboarding",
                  id: onboardingId,
                  status: "NEEDS_DETAILS",
                }
              : {
                  __typename: typename,
                  code: "CONFLICT",
                  reason: null,
                  retryAt: null,
                  message: "not finished",
                },
        } as never,
      };
    };
    return { reopen, sent };
  };

  test("takes the bottle out and puts the resumed draft back on To finish", async () => {
    const { remove, sent: removed } = stub();
    const { reopen, sent: reopened } = reopenStub();
    const filed = filedBottleOf({
      cellarId: "cellar-mine",
      cellarItemId: "bottle-just-added",
      resumed: true,
      itemOnboardingId: "draft-1",
    });
    assert.ok(filed !== undefined);
    await undoFinish(remove, reopen, filed);
    assert.deepEqual(removed, [
      { cellarId: "cellar-mine", cellarItemId: "bottle-just-added" },
    ]);
    assert.deepEqual(reopened, ["draft-1"]);
  });

  test("a fresh capture has no draft to bring back", async () => {
    const { remove } = stub();
    const { reopen, sent } = reopenStub();
    const filed = filedBottleOf({
      cellarId: "c",
      cellarItemId: "b",
      resumed: false,
      itemOnboardingId: "session-1",
    });
    assert.ok(filed !== undefined);
    assert.equal(filed.draftId, undefined);
    await undoFinish(remove, reopen, filed);
    assert.deepEqual(sent, []);
  });

  test("a bottle that stays in leaves the draft finished", async () => {
    const { remove } = stub("bottle-earlier");
    const { reopen, sent } = reopenStub();
    await assert.rejects(
      undoFinish(remove, reopen, {
        cellarId: "c",
        cellarItemId: "b",
        draftId: "draft-1",
      }),
    );
    assert.deepEqual(sent, []);
  });

  test("a refused reopen is an error that says the bottle is out", async () => {
    const { remove } = stub();
    const { reopen } = reopenStub("ConflictError");
    await assert.rejects(
      undoFinish(remove, reopen, {
        cellarId: "c",
        cellarItemId: "b",
        draftId: "draft-1",
      }),
      /bottle is out, but the draft did not come back/,
    );
  });

  // The +1 path closes the session fire-and-forget; the server's
  // closeAsMatched turns a NEEDS_DETAILS draft MATCHED whenever it arrives.
  const server = () => {
    const state = { status: "NEEDS_DETAILS" };
    let land: () => void = () => {};
    const client = {
      mutation: () => ({
        toPromise: () =>
          new Promise((resolve) => {
            land = () => {
              state.status = "MATCHED";
              resolve({
                data: {
                  closeItemOnboarding: {
                    __typename: "ItemOnboarding",
                    id: "draft-1",
                    status: "MATCHED",
                  },
                },
              });
            };
          }),
      }),
    } as never;
    const reopen: ReopenDraft = async ({ onboardingId }) => {
      state.status = "NEEDS_DETAILS";
      return {
        data: {
          reopenDraft: {
            __typename: "ItemOnboarding",
            id: onboardingId,
            status: "NEEDS_DETAILS",
          },
        } as never,
      };
    };
    return { state, client, reopen, land: () => land() };
  };
  const draftBottle: FiledBottle = {
    cellarId: "c",
    cellarItemId: "b",
    draftId: "draft-1",
  };

  test("a +1's close that lands after Undo starts cannot re-close the draft", async () => {
    const { state, client, reopen, land } = server();
    const { remove } = stub();
    void sendClose(client, "draft-1");
    const undone = undoFinish(remove, reopen, draftBottle, closeSettled);
    // Undo is waiting on the close: nothing reopened yet.
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(state.status, "NEEDS_DETAILS");
    land();
    await undone;
    assert.equal(state.status, "NEEDS_DETAILS");
  });

  test("a close that fails is waited for and then ignored", async () => {
    const { remove } = stub();
    const { reopen, sent } = reopenStub();
    const failing = {
      mutation: () => ({
        toPromise: () => Promise.reject(new Error("offline")),
      }),
    } as never;
    void sendClose(failing, "draft-1");
    await undoFinish(remove, reopen, draftBottle, closeSettled);
    assert.deepEqual(sent, ["draft-1"]);
  });
});

describe("filedBottleOf", () => {
  test("catalog only (no bottle kept) offers no Undo", () => {
    assert.equal(
      filedBottleOf({ cellarId: null, cellarItemId: "b" }),
      undefined,
    );
    assert.equal(filedBottleOf({ cellarId: "c" }), undefined);
  });
});

describe("undoLanding (F-212)", () => {
  test("Undo on a resumed draft lands on To finish, not the camera", () => {
    const filed = filedBottleOf({
      cellarId: "cellar-lake-house",
      cellarItemId: "bottle-new",
      resumed: true,
      itemOnboardingId: "draft-1",
    });
    assert.ok(filed !== undefined);
    assert.deepEqual(undoLanding(filed), { to: "href", href: "/to-finish" });
  });

  test("Undo on a fresh capture goes back to the camera", () => {
    const filed = filedBottleOf({
      cellarId: "cellar-home",
      cellarItemId: "bottle-new",
      itemOnboardingId: "session-1",
    });
    assert.ok(filed !== undefined);
    assert.deepEqual(undoLanding(filed), { to: "camera" });
  });
});

describe("undoFiled (H-77: several bottles from one add)", () => {
  const filed = {
    cellarId: "c",
    cellarItemId: "a",
    cellarItemIds: ["a", "b", "d"],
    draftId: "draft",
  };
  const never = async (): Promise<never> => {
    throw new Error("not this one");
  };

  test("some stayed: it says so, and the draft isn't reopened to add them twice", async () => {
    await assert.rejects(
      undoFinish(never, never, filed, undefined, async () => ({
        removed: 2,
        kept: 1,
        missing: 0,
      })),
      /Took back 2\. 1 has been opened or logged/,
    );
  });

  test("a refusal is an error, never taken back", async () => {
    await assert.rejects(
      undoFinish(never, never, filed, undefined, async () => null),
      /stayed in/,
    );
  });
});
