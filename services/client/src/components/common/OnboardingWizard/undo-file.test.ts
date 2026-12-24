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
  type SaveDraft,
  type TakeBack,
  type UndoProgress,
  UndoUnfinished,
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

const never = async (): Promise<never> => {
  throw new Error("not this one");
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
    await undoFiledBottle(remove, never, justAdded);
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
    await assert.rejects(undoFiledBottle(remove, never, filed));
  });

  const refuses =
    (code: string): RemoveFromCellar =>
    async () => ({
      data: {
        removeItemFromCellar: {
          __typename: "NotFoundError",
          code,
          reason: null,
          retryAt: null,
          message: "cellar_item b is not in cellar c",
        },
      } as never,
    });
  const bottle = { cellarId: "c", cellarItemId: "b" };

  test("R-6: a bottle the server has still to file is waited for, in its own cellar", async () => {
    const asked: unknown[] = [];
    const takeBack: TakeBack = async (...ask) => {
      asked.push(ask);
      return { removed: 1, kept: 0, missing: 0 };
    };
    await undoFiledBottle(refuses("NOT_FOUND"), takeBack, bottle);
    assert.deepEqual(asked, [["c", ["b"], { awaitFiling: true }]]);
  });

  test("one that never came, or is not yours, is said in plain words", async () => {
    const unfiled: TakeBack = async () => ({
      removed: 0,
      kept: 0,
      missing: 1,
      unfiled: true,
    });
    await assert.rejects(
      undoFiledBottle(refuses("NOT_FOUND"), unfiled, bottle),
      /Couldn’t take it back yet/,
    );
    await assert.rejects(
      undoFiledBottle(refuses("NOT_FOUND"), async () => null, bottle),
      { message: "That bottle stayed in. Try again." },
    );
    await assert.rejects(undoFiledBottle(refuses("FORBIDDEN"), never, bottle), {
      message: "That bottle stayed in. Try again.",
    });
  });
});
const no = { remove: never, takeBack: never, reopen: never, save: never };
/** Takes back whatever it is asked to, and records it. */
const taker = () => {
  const taken: unknown[] = [];
  const takeBack: TakeBack = async (cellarId, ids) => {
    taken.push([cellarId, ids]);
    return { removed: ids.length, kept: 0, missing: 0 };
  };
  return { takeBack, taken };
};

describe("undoFinish (F-209: a finished To finish draft)", () => {
  const reopenStub = (
    typename = "ItemOnboarding",
    draft: { cellarId: string | null; toFinishReason?: string } = {
      cellarId: "c",
    },
  ) => {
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
                  draftFields: { name: "Demo Cava" },
                  confirmedFields: ["name"],
                  vintageAnswer: "NON_VINTAGE",
                  toFinishReason: "UNFINISHED",
                  ...draft,
                }
              : {
                  __typename: typename,
                  code: typename === "ConflictError" ? "CONFLICT" : "NOT_FOUND",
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
    const { takeBack, taken } = taker();
    const { reopen, sent: reopened } = reopenStub("ItemOnboarding", {
      cellarId: "cellar-mine",
    });
    const filed = filedBottleOf({
      cellarId: "cellar-mine",
      cellarItemId: "bottle-just-added",
      resumed: true,
      itemOnboardingId: "draft-1",
    });
    assert.ok(filed !== undefined);
    await undoFinish({ ...no, takeBack, reopen }, filed);
    assert.deepEqual(taken, [["cellar-mine", ["bottle-just-added"]]]);
    assert.deepEqual(reopened, ["draft-1"]);
  });

  test("R-97: it comes back in the cellar it was filed in, with all it holds", async () => {
    const saves: unknown[] = [];
    let refused = false;
    const save: SaveDraft = async ({ input }) => {
      saves.push(input);
      return {
        data: {
          saveDraft: {
            __typename: refused ? "NotFoundError" : "ItemOnboarding",
          },
        } as never,
      };
    };
    const undo = (draft: {
      cellarId: string | null;
      toFinishReason?: string;
    }) =>
      undoFinish(
        {
          ...no,
          takeBack: taker().takeBack,
          save,
          reopen: reopenStub("ItemOnboarding", draft).reopen,
        },
        draftBottle,
      );
    assert.equal(await undo({ cellarId: "other" }), null);
    assert.deepEqual(saves, [
      {
        onboardingId: "draft-1",
        cellarId: "c",
        // LB42: Undo answers no match.
        fields: { name: "Demo Cava", noneOfThese: false },
        confirmedFields: ["name"],
        vintageAnswer: "NON_VINTAGE",
      },
    ]);
    // A `Which one?` is asked again, as it was.
    await undo({ cellarId: null, toFinishReason: "WHICH_ONE" });
    assert.equal(saves.length, 1);
    // One it can't put it back in is said.
    refused = true;
    assert.match((await undo({ cellarId: null })) ?? "", /Pick its cellar/);
  });

  test("VH-1, VH-5: it comes back as chosen at the add, in the cellar it was filed in", async () => {
    const saves: unknown[] = [];
    let refused = false;
    const save: SaveDraft = async ({ input }) => {
      saves.push(input);
      return {
        data: {
          saveDraft: {
            __typename: refused ? "NotFoundError" : "ItemOnboarding",
          },
        } as never,
      };
    };
    const input = {
      onboardingId: "draft-1",
      cellarId: "elsewhere",
      quantity: 4,
      fields: { name: "Demo Cava", attributes: { style: "RED" } },
      confirmedFields: ["style"],
      vintageAnswer: "UNANSWERED" as const,
    };
    const undo = (toFinishReason: string, typed: boolean) =>
      undoFinish(
        {
          ...no,
          takeBack: taker().takeBack,
          save,
          reopen: reopenStub("ItemOnboarding", {
            cellarId: "c",
            toFinishReason,
          }).reopen,
        },
        { ...draftBottle, chosen: { input, typed } },
      );
    assert.equal(await undo("UNFINISHED", true), null);
    assert.deepEqual(saves, [{ ...input, cellarId: "c" }]);
    // A `Which one?` nobody typed on is not answered by its Undo.
    assert.equal(await undo("WHICH_ONE", false), null);
    assert.equal(saves.length, 1);
    // Refused (no longer theirs): said, never claimed.
    refused = true;
    assert.match(
      (await undo("UNFINISHED", true)) ?? "",
      /What you changed may be missing/,
    );
  });

  describe("R-607: added as the catalog's drink, it comes back naming it", () => {
    const match = { type: "BEER", id: "ale", name: "Ferryman Amber" } as const;
    const undo = async (
      filed: FiledBottle | undefined,
      toFinishReason = "UNFINISHED",
    ) => {
      const saves: { fields?: unknown; itemType?: unknown }[] = [];
      assert.ok(filed !== undefined);
      const said = await undoFinish(
        {
          ...no,
          takeBack: taker().takeBack,
          save: async ({ input }) => {
            saves.push(input);
            return {
              data: { saveDraft: { __typename: "ItemOnboarding" } } as never,
            };
          },
          reopen: reopenStub("ItemOnboarding", {
            cellarId: "c",
            toFinishReason,
          }).reopen,
        },
        filed,
      );
      assert.equal(said, null);
      return saves;
    };
    const landed = {
      cellarId: "c",
      cellarItemId: "b",
      sessionOpen: true,
      itemOnboardingId: "draft-1",
      existingItemId: match.id,
      itemName: match.name,
      itemType: match.type,
    };
    const chosen = {
      typed: true,
      input: {
        onboardingId: "draft-1",
        itemType: "WINE" as const,
        fields: { name: "ferry", description: "Mine", noneOfThese: true },
        confirmedFields: ["description"],
      },
    };

    test("with what was typed beside it", async () => {
      const [save] = await undo(
        filedBottleOf({ ...landed, filedMatch: true }, chosen),
      );
      assert.deepEqual(save, {
        onboardingId: "draft-1",
        cellarId: "c",
        itemType: "BEER",
        fields: {
          name: "Ferryman Amber",
          description: "Mine",
          noneOfThese: false,
          match: { type: "BEER", id: "ale" },
        },
        confirmedFields: ["description", "name"],
      });
    });
    test("with no form behind it, or no cellar", async () => {
      for (const over of [{ resumed: true }, { cellarId: null }]) {
        const [save] = await undo(
          filedBottleOf({ ...landed, filedMatch: true, ...over }),
        );
        assert.equal(save?.itemType, "BEER");
        assert.partialDeepStrictEqual(save?.fields, {
          name: "Ferryman Amber",
          match: { type: "BEER", id: "ale" },
        });
      }
    });
    test("one it still asks Which one? of goes on asking", async () => {
      const filed = filedBottleOf({
        ...landed,
        filedMatch: true,
        resumed: true,
      });
      assert.deepEqual(await undo(filed, "WHICH_ONE"), []);
    });
    test("a drink the add made is as it was typed: it went with the add", async () => {
      const [save] = await undo(
        filedBottleOf({ ...landed, filedMatch: false }, chosen),
      );
      assert.deepEqual(save?.fields, chosen.input.fields);
    });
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
    await undoFinish({ ...no, remove, reopen }, filed);
    assert.deepEqual(sent, []);
  });

  test("a bottle that stays in leaves the draft finished", async () => {
    const { reopen, sent } = reopenStub();
    const takeBack: TakeBack = async () => ({
      removed: 0,
      kept: 1,
      missing: 0,
    });
    await assert.rejects(
      undoFinish({ ...no, takeBack, reopen }, draftBottle),
      /opened or logged/,
    );
    assert.deepEqual(sent, []);
  });

  test("a refused reopen is an error that says the bottle is out", async () => {
    const { takeBack } = taker();
    const { reopen } = reopenStub("NotFoundError");
    await assert.rejects(
      undoFinish({ ...no, takeBack, reopen }, draftBottle),
      /bottle is out, but the draft isn’t back/,
    );
  });

  test("R-308: a session that was never a draft: the bottle is out, and that is all of it", async () => {
    const { takeBack } = taker();
    const { reopen } = reopenStub("ConflictError");
    const progress: UndoProgress = {};
    assert.equal(
      await undoFinish({ ...no, takeBack, reopen }, draftBottle, progress),
      "Taken back out",
    );
    assert.equal(progress.noDraft, true);
    assert.equal(
      await undoFinish(
        { ...no, takeBack, reopen },
        { cellarId: null, draftId: "draft-1" },
      ),
      "Undone",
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
            cellarId: "c",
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
    const { takeBack } = taker();
    void sendClose(client, "draft-1");
    const undone = undoFinish(
      { ...no, takeBack, reopen, closeSettled },
      draftBottle,
    );
    // Undo is waiting on the close: nothing reopened yet.
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(state.status, "NEEDS_DETAILS");
    land();
    await undone;
    assert.equal(state.status, "NEEDS_DETAILS");
  });

  test("a close that fails is waited for and then ignored", async () => {
    const { takeBack } = taker();
    const { reopen, sent } = reopenStub();
    const failing = {
      mutation: () => ({
        toPromise: () => Promise.reject(new Error("offline")),
      }),
    } as never;
    void sendClose(failing, "draft-1");
    await undoFinish({ ...no, takeBack, reopen, closeSettled }, draftBottle);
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

describe("undoFinish of a draft added with no bottle (VN-3)", () => {
  const input = {
    onboardingId: "draft-1",
    cellarId: null,
    noCellar: true,
    fields: { name: "Demo Cava", attributes: {} },
  } as never;
  const filed = filedBottleOf(
    { cellarId: null, resumed: true, itemOnboardingId: "draft-1" },
    { input, typed: true },
  );
  const run = async (reopened: string, saved = "ItemOnboarding") => {
    const calls: string[] = [];
    assert.ok(filed);
    const said = await undoFinish(
      {
        remove: never,
        takeBack: never,
        closeSettled: async () => {},
        reopen: (async () => {
          calls.push("reopen");
          return { data: { reopenDraft: { __typename: reopened } } };
        }) as never,
        save: (async () => {
          calls.push("save");
          return { data: { saveDraft: { __typename: saved } } };
        }) as never,
      },
      filed,
    );
    return { calls, said };
  };

  test("the draft comes back, and no bottle is looked for", async () => {
    assert.deepEqual(await run("ItemOnboarding"), {
      calls: ["reopen", "save"],
      said: null,
    });
  });

  test("WN-5: a cellar that refused it isn't put back over Don't add to a cellar", async () => {
    for (const typed of [true, false]) {
      const wrote: unknown[] = [];
      const said = await undoFinish(
        {
          remove: never,
          takeBack: never,
          reopen: (async () => ({
            data: {
              reopenDraft: {
                __typename: "ItemOnboarding",
                toFinishReason: "WHICH_ONE",
                cellarId: "shut",
              },
            },
          })) as never,
          save: (async ({ input: sent }: { input: { cellarId: unknown } }) => {
            wrote.push(sent);
            const ok = sent.cellarId === null;
            return {
              data: {
                saveDraft: {
                  __typename: ok ? "ItemOnboarding" : "NotFoundError",
                },
              },
            };
          }) as never,
        },
        {
          cellarId: null,
          draftId: "draft-1",
          chosen: {
            typed,
            input: {
              onboardingId: "draft-1",
              cellarId: "shut",
              fields: { description: "Mine" },
            } as never,
          },
        },
      );
      assert.equal(said, null);
      assert.deepEqual(wrote, [
        {
          onboardingId: "draft-1",
          cellarId: null,
          noCellar: true,
          // A Which one? nobody typed over keeps its look-alikes.
          ...(typed ? { fields: { description: "Mine" } } : {}),
        },
      ]);
    }
  });

  test("someone else's draft is refused: nothing is saved, and it says so", async () => {
    await assert.rejects(run("NotFoundError"), /isn’t back on To finish/);
  });

  test("what was typed is refused: it says to check", async () => {
    const { said } = await run("ItemOnboarding", "NotFoundError");
    assert.match(said ?? "", /may be missing/);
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
  const back =
    (n: { removed: number; kept: number }): TakeBack =>
    async () => ({ missing: 0, ...n });
  const reopened: ReopenDraft = async ({ onboardingId }) => ({
    data: {
      reopenDraft: {
        __typename: "ItemOnboarding",
        id: onboardingId,
        cellarId: "c",
        draftFields: { name: "Case Lager" },
        confirmedFields: ["name"],
        vintageAnswer: "UNANSWERED",
      },
    } as never,
  });

  test("some stayed: the draft comes back counting only what came out", async () => {
    const saves: unknown[] = [];
    const save: SaveDraft = async ({ input }) => {
      saves.push(input);
      return { data: { saveDraft: { __typename: "ItemOnboarding" } } as never };
    };
    const takeBack = back({ removed: 2, kept: 1 });
    assert.match(
      (await undoFinish({ ...no, takeBack, reopen: reopened, save }, filed)) ??
        "",
      /Took back 2\. 1 has been opened or logged/,
    );
    assert.deepEqual(saves, [
      {
        onboardingId: "draft",
        cellarId: "c",
        fields: { name: "Case Lager", noneOfThese: false },
        confirmedFields: ["name"],
        vintageAnswer: "UNANSWERED",
        quantity: 2,
      },
    ]);
  });

  test("R-345: made six since, all out: the draft comes back with six", async () => {
    const saves: Record<string, unknown>[] = [];
    const save: SaveDraft = async ({ input }) => {
      saves.push(input as Record<string, unknown>);
      return { data: { saveDraft: { __typename: "ItemOnboarding" } } as never };
    };
    const takeBack = back({ removed: 6, kept: 0 });
    const words = await undoFinish(
      { ...no, takeBack, reopen: reopened, save },
      { ...filed, madeIt: 6 },
    );
    assert.equal(words, null);
    assert.equal(saves.length, 1);
    assert.equal(saves[0]?.quantity, 6);
    assert.deepEqual(saves[0]?.fields, {
      name: "Case Lager",
      noneOfThese: false,
    });
  });

  test("R-345: that count refused: it says to check it", async () => {
    const save: SaveDraft = async () => ({ data: null });
    const takeBack = back({ removed: 6, kept: 0 });
    assert.match(
      (await undoFinish(
        { ...no, takeBack, reopen: reopened, save },
        { ...filed, madeIt: 6 },
      )) ?? "",
      /count may be wrong/,
    );
  });

  test("the count refused: the draft is back, and it says to check it", async () => {
    const save: SaveDraft = async () => ({ data: null });
    const takeBack = back({ removed: 2, kept: 1 });
    assert.match(
      (await undoFinish({ ...no, takeBack, reopen: reopened, save }, filed)) ??
        "",
      /count may be wrong/,
    );
  });

  test("none came out: it says so, and the draft stays finished", async () => {
    await assert.rejects(
      undoFinish({ ...no, takeBack: back({ removed: 0, kept: 3 }) }, filed),
      /Nothing was taken back/,
    );
  });

  test("a refusal is an error, never taken back", async () => {
    await assert.rejects(
      undoFinish({ ...no, takeBack: async () => null }, filed),
      /Nothing was taken back/,
    );
  });
});

/** XA-4, XA-5: an answer lost halfway through Undo. */
describe("Undo tried again", () => {
  const run = (back: (Awaited<ReturnType<TakeBack>> | null)[]) => {
    const calls: string[] = [];
    let reopenLost = false;
    const takeBack: TakeBack = async () => {
      calls.push("takeBack");
      return back.shift() ?? null;
    };
    const reopen: ReopenDraft = async () => {
      calls.push("reopen");
      return reopenLost
        ? {}
        : {
            data: {
              reopenDraft: {
                __typename: "ItemOnboarding",
                id: "d1",
                toFinishReason: "DETAILS",
                draftFields: null,
              },
            } as never,
          };
    };
    const save: SaveDraft = async () => ({
      data: { saveDraft: { __typename: "ItemOnboarding" } } as never,
    });
    const progress: UndoProgress = {};
    const filed: FiledBottle = {
      cellarId: "c1",
      cellarItemId: "b1",
      cellarItemIds: ["b1", "b2"],
      draftId: "d1",
    };
    return {
      calls,
      lose: (lost: boolean) => {
        reopenLost = lost;
      },
      undo: () =>
        undoFinish({ remove: never, takeBack, reopen, save }, filed, progress),
    };
  };

  test("XA-4: no answer to the take-back isn't 'nothing'; again, what is gone went out, and the draft is back", async () => {
    const { calls, undo } = run([null, { removed: 0, kept: 0, missing: 2 }]);
    await assert.rejects(undo(), (error: Error) => {
      assert.ok(error instanceof UndoUnfinished);
      assert.match(error.message, /Not sure .* Try again/);
      return true;
    });
    assert.equal(await undo(), null);
    assert.deepEqual(calls, ["takeBack", "takeBack", "reopen"]);
  });

  test("R-307: once it is over, the same bottles filed again are taken out again", async () => {
    const all = { removed: 2, kept: 0, missing: 0 };
    const { calls, lose, undo } = run([all, all]);
    lose(true);
    await assert.rejects(undo());
    lose(false);
    assert.equal(await undo(), null);
    assert.equal(await undo(), null);
    assert.deepEqual(calls, [
      "takeBack",
      "reopen",
      "reopen",
      "takeBack",
      "reopen",
    ]);
  });

  test("XA-4: a request that never arrived is sent again", async () => {
    const { calls, undo } = run([null, { removed: 2, kept: 0, missing: 0 }]);
    await assert.rejects(undo());
    assert.equal(await undo(), null);
    assert.deepEqual(calls, ["takeBack", "takeBack", "reopen"]);
  });

  test("XA-5: the reopen lost: again, only the reopen is sent", async () => {
    const { calls, lose, undo } = run([{ removed: 2, kept: 0, missing: 0 }]);
    lose(true);
    await assert.rejects(undo(), UndoUnfinished);
    lose(false);
    assert.equal(await undo(), null);
    assert.deepEqual(calls, ["takeBack", "reopen", "reopen"]);
  });
});

describe("what Undo names", () => {
  const typed = { input: { onboardingId: "d1" }, typed: true };
  const filed = {
    cellarId: "c1",
    cellarItemId: "b1",
    itemOnboardingId: "d1",
    sessionOpen: true,
  };

  for (const itemType of ["WINE", "BEER", "SPIRIT", "COFFEE", "SAKE", "TEA"]) {
    test(`XA-6: a typed ${itemType} goes back on To finish with its words`, () => {
      const chosen = {
        ...typed,
        input: { onboardingId: "d1", itemType },
      } as never;
      const bottle = filedBottleOf(filed, chosen);
      assert.equal(bottle?.draftId, "d1");
      assert.equal(bottle?.chosen, chosen);
      assert.deepEqual(undoLanding(bottle as FiledBottle), {
        to: "href",
        href: "/to-finish",
      });
    });
  }

  test("YA-3: bottles an earlier add put in are not this one's to undo", () => {
    assert.equal(filedBottleOf({ ...filed, alreadyIn: 1 }, typed), undefined);
  });
});
