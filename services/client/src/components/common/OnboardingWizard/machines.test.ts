/**
 * The onboarding machine's capture path, end to end over fake actors:
 * upload → analyze → matching (N19) → quick review or the form.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Client } from "urql";
import { createActor, fromPromise, waitFor } from "xstate";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { type AiOutcome, aiOutcome } from "@/lib/ai/outcome";
import type {
  CloseOnboardingInput,
  DefaultValuesResult,
  FetchDefaultsInput,
  InsertCellarItemInput,
  RereadLabelsInput,
  RereadLabelsResult,
  SearchByImageInput,
  SearchCatalogInput,
  TopCandidate,
  UploadItemImageInput,
} from "./actors/types";
import { type ExistingItem, formDefaultsFromOnboarding } from "./adapter";
import type { CatalogMatch } from "./catalog-match";
import { OnboardingMachine, unreadableReason } from "./machines";

const labelRead = formDefaultsFromOnboarding("WINE", {
  name: "Château Margaux",
  wine: { vintage: "2015-01-01", style: "RED" },
});

const exact: CatalogMatch = {
  item: {
    id: "known",
    itemId: "known",
    name: "Château Margaux",
    vintage: "2015",
  },
  type: "WINE",
  source: "search",
  distance: 0.1,
  exact: true,
};

/** The bottles the add would file: the draft's own ids. */
const bottlesOf = (input: InsertCellarItemInput) =>
  Array.from({ length: input.quantity }, (_, n) => `${input.draftId}:${n}`);

const run = ({
  confidence = 0.95,
  match = null as CatalogMatch | null,
  inCellar = true,
  itemType = "WINE" as ApiItemType,
  addFails = false,
  imageMatches = [] as ExistingItem[] | Error,
  reread = null as RereadLabelsResult | Error | null,
  resumeId = undefined as string | undefined,
  onRestart = undefined as (() => void) | undefined,
  labelSent = undefined as boolean | undefined,
  storedFrontLabel = undefined as string | undefined,
  resumePhoto = undefined as string | undefined,
  draftCellarId = undefined as string | undefined,
  readAs = undefined as ApiItemType | undefined,
  candidateCount = undefined as number | undefined,
  unknownKind = undefined as boolean | undefined,
  reopenCount = undefined as number | undefined,
  topCandidate = undefined as TopCandidate | undefined,
  duplicateChecked = undefined as boolean | undefined,
  typed = false,
  extractionError = undefined as AiOutcome | undefined,
  refusedItemIds = undefined as readonly string[] | undefined,
}) => {
  const filed: InsertCellarItemInput[] = [];
  const closed: CloseOnboardingInput[] = [];
  const photographed: UploadItemImageInput[] = [];
  const searched: SearchCatalogInput[] = [];
  const imageSearched: SearchByImageInput[] = [];
  const reread_: RereadLabelsInput[] = [];
  const read: FetchDefaultsInput[] = [];
  const uploaded: unknown[] = [];
  const pushed: string[] = [];
  const machine = OnboardingMachine.provide({
    actors: {
      searchByImage: fromPromise(
        async ({ input }: { input: SearchByImageInput }) => {
          imageSearched.push(input);
          if (imageMatches instanceof Error) throw imageMatches;
          return imageMatches;
        },
      ),
      rereadLabels: fromPromise(
        async ({ input }: { input: RereadLabelsInput }) => {
          reread_.push(input);
          if (reread instanceof Error) throw reread;
          if (reread === null) throw new Error("no reread fixture");
          return reread;
        },
      ),
      uploadFiles: fromPromise(async ({ input }) => {
        uploaded.push(input);
        // No photo, no file: "Type it" uploads nothing.
        return input.frontLabel === undefined
          ? {}
          : { frontLabelFileId: "front" };
      }),
      fetchDefaults: fromPromise(
        async ({
          input,
        }: {
          input: FetchDefaultsInput;
        }): Promise<DefaultValuesResult> => {
          read.push(input);
          return {
            defaults: labelRead,
            wasRead: !typed && extractionError === undefined,
            itemOnboardingId: resumeId ?? "onb",
            confidence,
            ...(labelSent === undefined ? {} : { labelSent }),
            ...(storedFrontLabel === undefined
              ? {}
              : { frontLabelFileId: storedFrontLabel }),
            ...(draftCellarId === undefined ? {} : { draftCellarId }),
            ...(readAs === undefined ? {} : { itemType: readAs }),
            ...(candidateCount === undefined ? {} : { candidateCount }),
            ...(unknownKind === undefined ? {} : { unknownKind }),
            ...(reopenCount === undefined ? {} : { reopenCount }),
            ...(topCandidate === undefined ? {} : { topCandidate }),
            ...(duplicateChecked === undefined ? {} : { duplicateChecked }),
            ...(extractionError === undefined ? {} : { extractionError }),
            ...(refusedItemIds === undefined ? {} : { refusedItemIds }),
          };
        },
      ),
      searchCatalog: fromPromise(
        async ({ input }: { input: SearchCatalogInput }) => {
          searched.push(input);
          return match !== null &&
            input.excludeItemIds?.includes(match.item.itemId)
            ? null
            : match;
        },
      ),
      insertCellarItem: fromPromise(
        async ({ input }: { input: InsertCellarItemInput }) => {
          if (addFails) throw new Error("refused");
          filed.push(input);
          return { cellarItemIds: bottlesOf(input) };
        },
      ),
      closeOnboarding: fromPromise(
        async ({ input }: { input: CloseOnboardingInput }) => {
          closed.push(input);
          return true;
        },
      ),
      uploadItemImage: fromPromise(
        async ({ input }: { input: UploadItemImageInput }) => {
          photographed.push(input);
          return {};
        },
      ),
    },
  });
  const actor = createActor(machine, {
    input: {
      urqlClient: {} as Client,
      navigate: { push: (href: string) => pushed.push(href) },
      cellarId: inCellar ? "cellar-1" : undefined,
      itemType,
      resumeId,
      resumePhoto,
      onRestart,
    },
  });
  actor.start();
  if (resumeId === undefined) {
    actor.send(
      typed
        ? { type: "COMPLETE" }
        : {
            type: "COMPLETE",
            frontLabel: "data:image/jpeg;base64,AA==",
            declinedItemIds: ["declined"],
          },
    );
  }
  return {
    actor,
    filed,
    photographed,
    searched,
    closed,
    imageSearched,
    reread: reread_,
    read,
    uploaded,
    pushed,
  };
};

const settled = (actor: ReturnType<typeof run>["actor"]) =>
  waitFor(
    actor,
    (s) =>
      s.matches("form") ||
      ["quickReview", "finalPrompt", "addFailed"].includes(String(s.value)),
  );

describe("the read sorts before anything is looked up (RA-2, MC-whichone)", () => {
  const sorted = (actor: ReturnType<typeof run>["actor"]) =>
    waitFor(
      actor,
      (s) =>
        [
          "asked",
          "askedKind",
          "unreadable",
          "matching",
          "quickReview",
        ].includes(String(s.value)) || s.matches("form"),
    );

  test("two or more look-alikes ask Which one?, at any confidence", async () => {
    const { actor, searched } = run({ candidateCount: 2, confidence: 0.2 });
    assert.equal(String((await sorted(actor)).value), "asked");
    assert.equal(searched.length, 0);
  });

  test("one candidate is no ask: the read goes on to matching", async () => {
    const { actor } = run({ candidateCount: 1 });
    const state = await settled(actor);
    assert.notEqual(String(state.value), "asked");
  });

  test("None of these turns the ask into the form", async () => {
    const { actor } = run({ candidateCount: 3 });
    await sorted(actor);
    actor.send({ type: "NONE_OF_THESE" });
    assert.ok(actor.getSnapshot().matches("form"));
  });

  test("a camera shot that named no kind asks What is it?", async () => {
    const { actor } = run({ unknownKind: true });
    assert.equal(String((await sorted(actor)).value), "askedKind");
  });

  // F-63 (WALK-A-1): the reader unreachable (`ConflictError … could not be
  // reached`) is a failed read, not a read that named no kind.
  const unreachable = aiOutcome(
    { code: "UNKNOWN", reason: null },
    { fallback: "fill in the details yourself below" },
  );

  test("F-63: a reader that failed or was unreachable lands as unreadable", async () => {
    assert.equal(unreachable.kind, "retryable");
    const { actor } = run({ extractionError: unreachable });
    assert.equal(String((await sorted(actor)).value), "unreadable");
  });

  test("F-63: a failed read that also named no kind is unreadable, not What is it?", async () => {
    const { actor } = run({ extractionError: unreachable, unknownKind: true });
    assert.equal(String((await sorted(actor)).value), "unreadable");
  });

  test("F-63: the strip says Couldn't read the label for a failed reader, blurry otherwise", () => {
    assert.equal(unreadableReason(unreachable), "Couldn't read the label");
    const blank = aiOutcome({ code: "UNKNOWN", reason: "NOTHING_READ" }, {});
    assert.equal(unreadableReason(blank), undefined);
  });

  test("CAPTURE-10: a limit or a paused reader goes to the strip, which says which", async () => {
    const outcomeOf = (reason: "USER_CAP" | "SERVICE_BUDGET") =>
      aiOutcome({ code: "BUDGET_EXCEEDED", reason }, {});
    const capped = outcomeOf("USER_CAP");
    const { actor } = run({ extractionError: capped });
    assert.equal(String((await sorted(actor)).value), "unreadable");
    assert.match(unreadableReason(capped) ?? "", /^Limit reached\. Try again/);
    const paused = aiOutcome(
      { code: "CONFLICT", reason: "AI_UNCONFIGURED" },
      {},
    );
    assert.equal(paused.kind, "unavailable");
    const off = run({ extractionError: paused });
    assert.equal(String((await sorted(off.actor)).value), "unreadable");
    assert.match(unreadableReason(paused) ?? "", /paused/);
  });

  test("a resumed draft with no kind is never asked again here", async () => {
    const { actor } = run({ unknownKind: true, resumeId: "draft-1" });
    const state = await settled(actor);
    assert.notEqual(String(state.value), "askedKind");
  });
});

describe("same name, other vintage (F-8, FR-1, N46 3)", () => {
  const nearMatched = (actor: ReturnType<typeof run>["actor"]) =>
    waitFor(
      actor,
      (s) =>
        ["nearMatch", "quickReview", "finalPrompt"].includes(String(s.value)) ||
        s.matches("form"),
    );

  // The read is Château Margaux 2015; the catalogue holds only the 2009, so
  // the lookup files no exact match (it drops other vintages).
  const other = { name: "Château Margaux", confidence: 0.98, year: "2009" };

  test("a sure read of a known name at another year asks Is this it?", async () => {
    const { actor, filed } = run({ candidateCount: 1, topCandidate: other });
    assert.equal(String((await nearMatched(actor)).value), "nearMatch");
    assert.equal(filed.length, 0, "never a silent +1");
  });

  test("it asks whether or not the duplicate check ran: it is no score", async () => {
    const { actor } = run({
      candidateCount: 1,
      topCandidate: other,
      duplicateChecked: true,
    });
    assert.equal(String((await nearMatched(actor)).value), "nearMatch");
  });

  test("the same name and year stays RA-2's +1", async () => {
    const { actor } = run({
      candidateCount: 1,
      topCandidate: { ...other, year: "2015" },
      match: exact,
    });
    assert.equal(String((await nearMatched(actor)).value), "quickReview");
  });
});

describe("a match the server is sure of, and the lookup here didn't file (R-510)", () => {
  const sure = {
    candidateCount: 1,
    topCandidate: { name: "Château Margaux", confidence: 0.98, year: "2015" },
    duplicateChecked: true,
  };
  const outcome = async (options: Parameters<typeof run>[0]) => {
    const { actor } = run(options);
    const state = await waitFor(
      actor,
      (s) =>
        ["nearMatch", "asked", "quickReview"].includes(String(s.value)) ||
        s.matches("form"),
    );
    return String(state.value);
  };

  test("a photo's asks on the strip: never New", async () => {
    assert.equal(await outcome(sure), "nearMatch");
  });

  test("a reopened draft's asks over the page: never the bare form", async () => {
    assert.equal(await outcome({ ...sure, resumeId: "draft-1" }), "asked");
  });

  test("R-566: a draft whose match was turned down opens the form, not the same ask", async () => {
    const { actor } = run({
      match: exact,
      resumeId: "draft-1",
      refusedItemIds: ["known"],
    });
    const { value, context } = await waitFor(
      actor,
      (s) => s.matches("form") || s.matches("quickReview"),
    );
    assert.notEqual(value, "quickReview");
    assert.equal(context.catalogMatch, undefined);
  });

  test("one it isn't sure of still opens the form", async () => {
    const topCandidate = { ...sure.topCandidate, confidence: 0.6 };
    const { actor } = run({ ...sure, topCandidate, resumeId: "draft-1" });
    assert.ok((await waitFor(actor, (s) => s.matches("form"))) !== undefined);
  });
});

describe("Is this it? only on the check's word (F-9, FR-2)", () => {
  const lookAlike = { name: "Château Palmer", confidence: 0.95 };
  const outcome = async (duplicateChecked?: boolean) => {
    const { actor } = run({
      candidateCount: 1,
      topCandidate: lookAlike,
      ...(duplicateChecked === undefined ? {} : { duplicateChecked }),
    });
    return String(
      (
        await waitFor(
          actor,
          (s) =>
            ["nearMatch", "quickReview"].includes(String(s.value)) ||
            s.matches("form"),
        )
      ).value,
    );
  };

  test("the check answered this read: a p 0.95 look-alike asks", async () => {
    assert.equal(await outcome(true), "nearMatch");
  });

  test("the check did not run (degrade, no photo): 0.95 is closeness, no ask", async () => {
    assert.notEqual(await outcome(false), "nearMatch");
    assert.notEqual(await outcome(), "nearMatch");
  });
});

describe("the kind follows the shot (F-227)", () => {
  test("a read that moved to the label's kind goes on as that kind", async () => {
    const { actor, searched } = run({ confidence: 0.5, readAs: "BEER" });
    await settled(actor);
    assert.equal(actor.getSnapshot().context.itemType, "BEER");
    assert.equal(searched[0]?.itemType, "BEER");
  });

  test("a read that names no kind keeps the picked one", async () => {
    const { actor } = run({ confidence: 0.5 });
    await settled(actor);
    assert.equal(actor.getSnapshot().context.itemType, "WINE");
  });
});

describe("a typed draft's kind is the person's to choose (F-4)", () => {
  test("Type it: the form takes a new kind", async () => {
    const { actor } = run({ typed: true, confidence: 0 });
    const state = await settled(actor);
    assert.ok(state.matches("form"));
    assert.equal(state.context.itemType, "WINE");
    actor.send({ type: "SET_TYPE", itemType: "BEER" });
    assert.equal(actor.getSnapshot().context.itemType, "BEER");
    assert.ok(actor.getSnapshot().matches("form"));
  });

  test("R-454: so is a photo's that couldn't be read", async () => {
    const { actor } = run({
      confidence: 0,
      resumeId: "onb-failed",
      labelSent: true,
      storedFrontLabel: "stored-front",
      extractionError: {
        kind: "nothing-read",
        title: "Too blurry to read",
      } as AiOutcome,
    });
    const state = await settled(actor);
    assert.ok(state.matches("form"));
    actor.send({ type: "SET_TYPE", itemType: "BEER" });
    assert.equal(actor.getSnapshot().context.itemType, "BEER");
  });

  test("a label read keeps the kind it was read as", async () => {
    const { actor } = run({ confidence: 0 });
    const state = await settled(actor);
    assert.ok(state.matches("form"));
    actor.send({ type: "SET_TYPE", itemType: "BEER" });
    assert.equal(actor.getSnapshot().context.itemType, "WINE");
  });
});

describe("matching (N19)", () => {
  test("the read goes to the catalogue lookup, declined items excluded", async () => {
    const { actor, searched } = run({ confidence: 0.5 });
    await settled(actor);
    assert.equal(searched.length, 1);
    assert.equal(searched[0]?.defaults.values.name, "Château Margaux");
    assert.deepEqual(searched[0]?.excludeItemIds, ["declined"]);
  });

  test("no match → the form, as before", async () => {
    const { actor } = run({ confidence: 0.5 });
    const state = await settled(actor);
    assert.ok(state.matches("form"));
    assert.equal(state.context.catalogMatch, undefined);
  });

  test("a match leads the form; +1 bottle files the known item", async () => {
    const { actor, filed } = run({
      confidence: 0.5,
      match: { ...exact, exact: false },
    });
    const state = await settled(actor);
    assert.ok(state.matches("form"));
    assert.equal(state.context.catalogMatch?.item.itemId, "known");
    actor.send({ type: "USE_MATCH" });
    await waitFor(actor, (s) => s.value === "finalPrompt");
    assert.equal(filed.length, 1);
    assert.equal(filed[0]?.itemId, "known");
    assert.equal(filed[0]?.cellarId, "cellar-1");
  });

  test("outside a cellar the match is used as the item, no bottle filed", async () => {
    const { actor, filed, photographed } = run({
      confidence: 0.5,
      match: exact,
      inCellar: false,
    });
    await settled(actor);
    actor.send({ type: "USE_MATCH" });
    await waitFor(actor, (s) => s.value === "finalPrompt");
    assert.equal(filed.length, 0);
    assert.equal(photographed[0]?.itemId, "known");
  });

  test("No, it's new: the prompt goes and the item joins the declined", async () => {
    const { actor } = run({ confidence: 0.5, match: exact });
    await settled(actor);
    actor.send({ type: "DISMISS_MATCH" });
    const state = actor.getSnapshot();
    assert.ok(state.matches("form"));
    assert.equal(state.context.catalogMatch, undefined);
    assert.deepEqual(state.context.declinedItemIds, ["declined", "known"]);
  });

  test("Add that one instead (DECISIONS 34): the declined match is filed, nothing created", async () => {
    const { actor, filed } = run({ confidence: 0.5, match: exact });
    await settled(actor);
    actor.send({ type: "DISMISS_MATCH" });
    assert.equal(
      actor.getSnapshot().context.declinedMatch?.item.itemId,
      "known",
    );
    actor.send({ type: "USE_DECLINED_MATCH" });
    await waitFor(actor, (s) => s.value === "finalPrompt");
    assert.equal(filed.length, 1);
    assert.equal(filed[0]?.itemId, "known");
    assert.equal(filed[0]?.cellarId, "cellar-1");
  });

  test("with nothing declined, Add that one instead does nothing", async () => {
    const { actor, filed } = run({ confidence: 0.5 });
    await settled(actor);
    actor.send({ type: "USE_DECLINED_MATCH" });
    assert.ok(actor.getSnapshot().matches("form"));
    assert.equal(filed.length, 0);
  });

  test("a failed lookup is the old path to the form", async () => {
    const machine = OnboardingMachine.provide({
      actors: {
        uploadFiles: fromPromise(async () => ({ frontLabelFileId: "f" })),
        fetchDefaults: fromPromise(async (): Promise<DefaultValuesResult> => ({
          defaults: labelRead,
          itemOnboardingId: "onb",
          confidence: 1,
        })),
        searchCatalog: fromPromise(async (): Promise<CatalogMatch | null> => {
          throw new Error("network");
        }),
      },
    });
    const actor = createActor(machine, {
      input: {
        urqlClient: {} as Client,
        navigate: { push: () => {} },
        cellarId: "c",
        itemType: "WINE",
      },
    });
    actor.start();
    actor.send({ type: "COMPLETE", frontLabel: "data:x" });
    const state = await settled(actor);
    assert.ok(state.matches("form"));
  });

  test("a lookup that never answers times out to the form", async () => {
    const machine = OnboardingMachine.provide({
      delays: { catalogMatchTimeout: 20 },
      actors: {
        uploadFiles: fromPromise(async () => ({ frontLabelFileId: "f" })),
        fetchDefaults: fromPromise(async (): Promise<DefaultValuesResult> => ({
          defaults: labelRead,
          itemOnboardingId: "onb",
          confidence: 1,
        })),
        searchCatalog: fromPromise(
          () => new Promise<CatalogMatch | null>(() => {}),
        ),
      },
    });
    const actor = createActor(machine, {
      input: {
        urqlClient: {} as Client,
        navigate: { push: () => {} },
        cellarId: "c",
        itemType: "WINE",
      },
    });
    actor.start();
    actor.send({ type: "COMPLETE", frontLabel: "data:x" });
    const state = await settled(actor);
    assert.ok(state.matches("form"));
    assert.equal(state.context.catalogMatch, undefined);
  });
});

describe("quick add (N02: only another bottle of a known item)", () => {
  test("an exact match at high confidence → the card; CONFIRM files that item", async () => {
    const { actor, filed } = run({ confidence: 0.95, match: exact });
    const state = await settled(actor);
    assert.equal(state.value, "quickReview");
    actor.send({ type: "CONFIRM" });
    await waitFor(actor, (s) => s.value === "finalPrompt");
    assert.deepEqual(
      filed.map((f) => f.itemId),
      ["known"],
      "the matched catalogue item — nothing was created",
    );
  });

  test("high confidence with no match → the form, never the countdown", async () => {
    const { actor } = run({ confidence: 1, match: null });
    assert.ok((await settled(actor)).matches("form"));
  });

  test("a near (not exact) match → the form, led by the tap-to-use prompt", async () => {
    const { actor } = run({ confidence: 1, match: { ...exact, exact: false } });
    const state = await settled(actor);
    assert.ok(state.matches("form"));
    assert.equal(state.context.catalogMatch?.item.itemId, "known");
  });

  test("outside a cellar an exact match is still only offered", async () => {
    const { actor } = run({ confidence: 1, match: exact, inCellar: false });
    assert.ok((await settled(actor)).matches("form"));
  });

  test("VF-13: a shot with no cellar picked on purpose is saved with no question", async () => {
    const { actor, filed } = run({
      confidence: 1,
      match: exact,
      inCellar: false,
    });
    actor.send({ type: "SET_CELLAR", cellarId: null, chosen: true });
    assert.equal((await settled(actor)).value, "quickReview");
    actor.send({ type: "CONFIRM" });
    await waitFor(actor, (s) => s.value === "finalPrompt");
    assert.deepEqual(filed, [], "no bottle anywhere");
  });

  test("VF-13: a cellar refused or not settled is still asked about", async () => {
    const { actor, filed } = run({
      confidence: 1,
      match: exact,
      inCellar: false,
    });
    actor.send({ type: "SET_CELLAR", cellarId: null, chosen: false });
    assert.ok((await settled(actor)).matches("form"));
    assert.deepEqual(filed, []);
  });

  test("'No cellar' chosen on the card: CONFIRM uses the match, files no bottle", async () => {
    const { actor, filed, photographed } = run({
      confidence: 0.95,
      match: exact,
    });
    assert.equal((await settled(actor)).value, "quickReview");
    actor.send({ type: "SET_CELLAR", cellarId: null });
    actor.send({ type: "CONFIRM" });
    const state = await waitFor(actor, (s) => s.value === "finalPrompt");
    assert.deepEqual(filed, [], "no cellar, so no bottle");
    assert.deepEqual(
      photographed.map((p) => p.itemId),
      ["known"],
      "the matched item is the result — nothing created",
    );
    assert.equal(state.context.existingItemId, "known");
  });

  test("Not this one → the form, the item declined", async () => {
    const { actor } = run({ confidence: 1, match: exact });
    await settled(actor);
    actor.send({ type: "EDIT" });
    const state = actor.getSnapshot();
    assert.ok(state.matches("form"));
    assert.equal(state.context.catalogMatch, undefined);
    assert.ok(state.context.declinedItemIds.includes("known"));
  });
});

describe("the onboarding is closed when an existing item is filed", () => {
  const closedIds = (closed: CloseOnboardingInput[]) =>
    closed.map((c) => c.itemOnboardingId);

  test("quick-add CONFIRM closes the session analyze opened", async () => {
    const { actor, closed } = run({ confidence: 0.95, match: exact });
    await settled(actor);
    actor.send({ type: "CONFIRM" });
    await waitFor(actor, (s) => s.value === "finalPrompt");
    await waitFor(actor, () => closed.length > 0);
    assert.deepEqual(closedIds(closed), ["onb"]);
  });

  test("+1 bottle closes it, in a cellar or not", async () => {
    for (const inCellar of [true, false]) {
      const { actor, closed } = run({
        confidence: 0.5,
        match: exact,
        inCellar,
      });
      await settled(actor);
      actor.send({ type: "USE_MATCH" });
      await waitFor(actor, (s) => s.value === "finalPrompt");
      await waitFor(actor, () => closed.length > 0);
      assert.deepEqual(closedIds(closed), ["onb"], `inCellar=${inCellar}`);
    }
  });

  // H5C-be-mig-1 (H5-202): the close names the session's reopenCount, so a
  // draft reopened elsewhere since is left as it is (a late close).
  test("a session the wizard started closes expecting reopenCount 0", async () => {
    const { actor, closed } = run({ confidence: 0.95, match: exact });
    await settled(actor);
    actor.send({ type: "CONFIRM" });
    await waitFor(actor, () => closed.length > 0);
    assert.deepEqual(
      closed.map((c) => c.expectedReopenCount),
      [0],
    );
  });

  test("a resumed draft closes expecting the reopenCount it was read at", async () => {
    const { actor, closed } = run({
      confidence: 0.5,
      match: exact,
      resumeId: "draft-1",
      reopenCount: 3,
    });
    await settled(actor);
    actor.send({ type: "USE_MATCH" });
    await waitFor(actor, () => closed.length > 0);
    assert.deepEqual(
      closed.map((c) => [c.itemOnboardingId, c.expectedReopenCount]),
      [["draft-1", 3]],
    );
  });

  test("a created item does not (confirmItemOnboarding closes its own)", async () => {
    const { actor, closed } = run({ confidence: 0.5, match: null });
    await settled(actor);
    actor.send({ type: "CREATED", itemId: "new" });
    await waitFor(actor, (s) => s.value === "finalPrompt");
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(closed, []);
  });

  test("a bottle that failed to file leaves the session open", async () => {
    const { actor, closed } = run({
      confidence: 0.95,
      match: exact,
      addFails: true,
    });
    await settled(actor);
    actor.send({ type: "CONFIRM" });
    await waitFor(actor, (s) => s.value === "addFailed");
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(closed, []);
  });

  test("VH-7: then no cellar picked, Try again finishes with none and files nothing", async () => {
    const { actor, filed } = run({
      confidence: 0.95,
      match: exact,
      addFails: true,
    });
    await settled(actor);
    actor.send({ type: "CONFIRM" });
    await waitFor(actor, (s) => s.value === "addFailed");
    const tried = filed.length;
    actor.send({ type: "SET_CELLAR", cellarId: null, chosen: true });
    actor.send({ type: "RETRY" });
    await waitFor(actor, (s) => s.value === "finalPrompt");
    assert.equal(filed.length, tried);
  });
});

const wineMatch = (itemId: string, name = itemId): ExistingItem => ({
  item: { id: itemId, itemId, name },
  type: "WINE",
});

describe("snap-once (X05): the photo search rides beside the read (G32, D12)", () => {
  test("the shutter's photo is searched, as the type being added, and its matches lead the draft", async () => {
    const { actor, imageSearched, uploaded } = run({
      confidence: 0.5,
      imageMatches: [wineMatch("w1"), wineMatch("declined")],
    });
    await settled(actor);
    await waitFor(actor, (s) => s.context.imageMatches.length > 0);
    assert.equal(imageSearched.length, 1);
    // X06: the search reads the label's own file — one upload, not two.
    assert.equal(uploaded.length, 1);
    assert.equal(imageSearched[0]?.imageFileId, "front");
    assert.equal(imageSearched[0]?.itemType, "WINE");
    // Items declined earlier are not offered again.
    assert.deepEqual(
      actor.getSnapshot().context.imageMatches.map((m) => m.item.itemId),
      ["w1"],
    );
  });

  test("a photo search that fails costs nothing", async () => {
    const { actor } = run({
      confidence: 0.5,
      imageMatches: new Error("IMAGE_SEARCH_UNAVAILABLE"),
    });
    const state = await settled(actor);
    assert.ok(state.matches("form"));
    assert.deepEqual(state.context.imageMatches, []);
    assert.equal(state.status, "active");
  });

  test("a photo match files that item, and the session closes as matched", async () => {
    const { actor, filed, closed } = run({
      confidence: 0.5,
      imageMatches: [wineMatch("w1", "Ridge Lytton Springs")],
    });
    await settled(actor);
    await waitFor(actor, (s) => s.context.imageMatches.length > 0);
    actor.send({ type: "USE_IMAGE_MATCH", item: wineMatch("w1", "Ridge") });
    const state = await waitFor(actor, (s) => s.value === "finalPrompt");
    assert.deepEqual(
      filed.map((f) => f.itemId),
      ["w1"],
    );
    assert.equal(state.context.itemName, "Ridge");
    await waitFor(actor, () => closed.length > 0);
  });

  test("the display photo is the front label (N21), attached from its upload (X06)", async () => {
    const { actor, filed, photographed } = run({ confidence: 0.5 });
    await settled(actor);
    actor.send({
      type: "CREATED",
      itemId: "new",
      name: "New wine",
      filed: { cellarItemIds: ["b1"], count: 1 },
    });
    await waitFor(actor, (s) => s.value === "finalPrompt");
    assert.deepEqual(filed, [], "the bottle is in already");
    assert.equal(photographed[0]?.displayImageFileId, "front");
  });

  test("R-397: added as a batch, the server put its label on; nothing is sent", async () => {
    const { actor, filed, photographed } = run({ confidence: 0.5 });
    await settled(actor);
    actor.send({
      type: "CREATED",
      itemId: "new",
      name: "New wine",
      filed: { batchId: "batch-1", cellarItemIds: ["b1", "b2"], count: 2 },
    });
    const { context } = await waitFor(actor, (s) => s.value === "finalPrompt");
    assert.deepEqual([filed, photographed], [[], []]);
    assert.equal(context.batchId, "batch-1");
    assert.equal(context.filedCount, 2);
    assert.equal(context.cellarItemId, "b1");
  });

  test("R-397: bottles still owed, their drink not read: View finds it by its draft", async () => {
    const { actor, pushed } = run({ confidence: 0.5 });
    await settled(actor);
    actor.send({
      type: "CREATED",
      name: "New wine",
      filed: { batchId: "batch-1", cellarItemIds: ["b1"], count: 1 },
    });
    const { context } = await waitFor(actor, (s) => s.value === "finalPrompt");
    actor.send({ type: "DONE" });
    assert.equal(pushed[0], `/add?draft=${context.itemOnboardingId}`);
  });

  test("a catalogued pick with no cellar attaches the label's file too", async () => {
    const { actor, photographed } = run({
      confidence: 0.5,
      inCellar: false,
      imageMatches: [wineMatch("w1")],
    });
    await settled(actor);
    await waitFor(actor, (s) => s.context.imageMatches.length > 0);
    actor.send({ type: "USE_IMAGE_MATCH", item: wineMatch("w1") });
    await waitFor(actor, (s) => s.value === "finalPrompt");
    assert.equal(photographed[0]?.displayImageFileId, "front");
  });

  test("never creates an item without the person's tap (D25)", async () => {
    // A high-confidence read with no catalogue match waits in the form.
    const { actor, filed } = run({ confidence: 1 });
    const state = await settled(actor);
    assert.ok(state.matches("form"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(filed, []);
  });
});

describe("the optional back label (N21) is a re-read under a new session", () => {
  const backRead = formDefaultsFromOnboarding("WINE", {
    name: "Château Margaux",
    region: "Margaux",
  });

  test("refills the draft, and confirm uses the new session", async () => {
    const { actor, reread } = run({
      confidence: 0.5,
      reread: {
        defaults: backRead,
        itemOnboardingId: "onb-2",
        confidence: 0.8,
        backLabelFileId: "back",
      },
    });
    await settled(actor);
    actor.send({ type: "BACK_LABEL", image: "data:back" });
    assert.ok(actor.getSnapshot().matches({ form: "rereading" }));
    const state = await waitFor(actor, (s) => s.matches({ form: "idle" }));
    assert.equal(reread[0]?.frontLabelFileId, "front");
    assert.equal(reread[0]?.backLabel, "data:back");
    assert.equal(state.context.itemOnboardingId, "onb-2");
    assert.equal(state.context.refill?.id, "onb-2");
    assert.equal(state.context.backLabelFileId, "back");
  });

  test("a refused re-read keeps the first draft and says why", async () => {
    const { actor } = run({
      confidence: 0.5,
      reread: {
        defaults: formDefaultsFromOnboarding("WINE", {}),
        itemOnboardingId: "onb-2",
        confidence: 0,
        backLabelFileId: "back",
        extractionError: {
          kind: "nothing-read",
          title: "Nothing to read",
          message: "…",
          retryAt: null,
          canRetry: false,
          tone: "neutral",
        },
      },
    });
    const first = await settled(actor);
    const id = first.context.itemOnboardingId;
    actor.send({ type: "BACK_LABEL", image: "data:back" });
    const state = await waitFor(
      actor,
      (s) => s.matches({ form: "idle" }) && s.context.rereadError !== undefined,
    );
    assert.equal(state.context.itemOnboardingId, id);
    assert.equal(state.context.refill, undefined);
  });
});

describe("the real ending (N21's success sheet)", () => {
  test("Snap another starts over in place", async () => {
    let restarted = 0;
    const { actor } = run({
      confidence: 0.5,
      onRestart: () => {
        restarted += 1;
      },
    });
    await settled(actor);
    actor.send({ type: "CREATED", itemId: "new" });
    await waitFor(actor, (s) => s.value === "finalPrompt");
    actor.send({ type: "SNAP_ANOTHER" });
    assert.equal(restarted, 1);
    assert.equal(actor.getSnapshot().status, "done");
  });

  test("View bottle shows the bottle's page and uncorks nothing (START-13)", async () => {
    const { actor, pushed } = run({ confidence: 0.5 });
    await settled(actor);
    actor.send({
      type: "CREATED",
      itemId: "new",
      filed: { cellarItemIds: ["b1"], count: 1 },
    });
    const filed = await waitFor(actor, (s) => s.value === "finalPrompt");
    actor.send({ type: "DONE" });
    assert.equal(
      pushed[0],
      `/cellars/cellar-1/wines/${filed.context.cellarItemId}`,
    );
  });

  test("F-36: View bottle keeps the success sheet up until the page changes", async () => {
    // The sheet holds a history entry (overlays/layers.ts). Closing it in the
    // same commit as the push takes that entry back off with history.back(),
    // which lands before Next's pushState and undoes the navigation: the URL
    // stayed on /add and the page emptied. Leaving keeps the sheet mounted.
    const { actor, pushed } = run({ confidence: 0.5 });
    await settled(actor);
    actor.send({ type: "CREATED", itemId: "new" });
    await waitFor(actor, (s) => s.value === "finalPrompt");
    actor.send({ type: "DONE" });
    assert.equal(actor.getSnapshot().value, "leaving");
    assert.equal(actor.getSnapshot().status, "active");
    assert.equal(pushed.length, 1);
  });

  test("F-36: Done leaves the same way, and nothing sends twice", async () => {
    const { actor, pushed } = run({ confidence: 0.5 });
    await settled(actor);
    actor.send({ type: "CREATED", itemId: "new" });
    await waitFor(actor, (s) => s.value === "finalPrompt");
    actor.send({ type: "DONE" });
    actor.send({ type: "DONE" });
    assert.equal(actor.getSnapshot().value, "leaving");
    assert.equal(pushed.length, 1);
  });
});

describe("defaults the person can change (X05)", () => {
  test("the cellar can change until the bottle is filed", async () => {
    const { actor, filed } = run({
      confidence: 0.5,
      inCellar: false,
      imageMatches: [wineMatch("w1")],
    });
    await settled(actor);
    await waitFor(actor, (s) => s.context.imageMatches.length > 0);
    actor.send({ type: "SET_CELLAR", cellarId: "home" });
    actor.send({ type: "USE_IMAGE_MATCH", item: wineMatch("w1") });
    await waitFor(actor, (s) => s.value === "finalPrompt");
    assert.equal(filed[0]?.cellarId, "home");
  });

  test("a barcode-chooser pick of another type files under that type", async () => {
    const { actor, filed } = run({ confidence: 0.5, resumeId: "x" });
    await settled(actor);
    // A fresh run, choosing at the capture step.
    const fresh = createActor(
      OnboardingMachine.provide({
        actors: {
          insertCellarItem: fromPromise(
            async ({ input }: { input: InsertCellarItemInput }) => {
              filed.push(input);
              return { cellarItemIds: bottlesOf(input) };
            },
          ),
        },
      }),
      {
        input: {
          urqlClient: {} as Client,
          navigate: { push: () => {} },
          cellarId: "c",
          itemType: "WINE",
        },
      },
    ).start();
    fresh.send({
      type: "COMPLETE",
      existingItemId: "beer-1",
      existingItemType: "BEER",
      existingItemName: "Spotted Cow",
    });
    const state = await waitFor(fresh, (s) => s.value === "finalPrompt");
    assert.equal(state.context.itemType, "BEER");
    assert.equal(filed.at(-1)?.itemType, "BEER");
    assert.equal(state.context.itemName, "Spotted Cow");
  });
});

describe("R-4: a read that never answers", () => {
  const unanswered = async (resumeId?: string) => {
    let asks = 0;
    let answers = false;
    const actor = createActor(
      OnboardingMachine.provide({
        actors: {
          uploadFiles: fromPromise(async () => ({})),
          searchCatalog: fromPromise(async () => null),
          fetchDefaults: fromPromise(async (): Promise<DefaultValuesResult> => {
            asks += 1;
            if (!answers) throw new Error("no answer");
            return {
              defaults: labelRead,
              itemOnboardingId: resumeId ?? "onb",
              confidence: 0,
            };
          }),
        },
      }),
      {
        input: {
          urqlClient: {} as Client,
          navigate: { push: () => {} },
          itemType: "WINE",
          resumeId,
        },
      },
    );
    actor.start();
    if (resumeId === undefined) actor.send({ type: "COMPLETE" });
    const state = await waitFor(
      actor,
      (s) => s.matches("form") || s.matches("unopened"),
    );
    return {
      actor,
      state,
      asked: () => asks,
      answer: () => {
        answers = true;
      },
    };
  };

  test("a saved draft has no form, and Try again asks afresh", async () => {
    const { actor, state, asked, answer } = await unanswered("draft-1");
    assert.equal(state.value, "unopened");
    assert.equal(asked(), 3);
    answer();
    actor.send({ type: "RETRY" });
    await waitFor(actor, (s) => s.matches("matching") || s.matches("form"));
    assert.equal(asked(), 4);
  });

  test("a new bottle still gets its empty form", async () => {
    const { state } = await unanswered();
    assert.ok(state.matches("form"));
  });
});

describe("background continuation (X05): a resumed draft", () => {
  test("opens on the read under the same session, without a photo upload", async () => {
    const { actor, read, uploaded } = run({
      confidence: 0.5,
      resumeId: "onb-left",
      labelSent: true,
    });
    const state = await settled(actor);
    assert.ok(state.matches("form"));
    assert.deepEqual(uploaded, []);
    assert.equal(read[0]?.itemOnboardingId, "onb-left");
    assert.equal(state.context.labelSent, true);
  });

  test("after a full reload, the session's label file is its photo (X06)", async () => {
    const { actor, photographed, imageSearched, uploaded } = run({
      confidence: 0.5,
      resumeId: "onb-left",
      labelSent: true,
      storedFrontLabel: "stored-front",
    });
    const state = await settled(actor);
    assert.deepEqual(uploaded, []);
    assert.equal(state.context.frontLabelFileId, "stored-front");
    assert.equal(state.context.displayImageFileId, "stored-front");
    await waitFor(actor, () => imageSearched.length > 0);
    assert.equal(imageSearched[0]?.imageFileId, "stored-front");
    actor.send({
      type: "CREATED",
      itemId: "new",
      filed: { cellarItemIds: ["b1"], count: 1 },
    });
    await waitFor(actor, (s) => s.value === "finalPrompt");
    assert.equal(photographed[0]?.displayImageFileId, "stored-front");
    assert.equal(photographed[0]?.displayImage, undefined);
  });

  test("a resume that still holds its capture keeps it as the display photo", async () => {
    const { actor } = run({
      confidence: 0.5,
      resumeId: "onb-left",
      storedFrontLabel: "stored-front",
      resumePhoto: "data:held",
    });
    const state = await settled(actor);
    assert.equal(state.context.displayImageDataUrl, "data:held");
    assert.equal(state.context.displayImageFileId, "stored-front");
  });
});

describe("resuming a saved draft (F-59)", () => {
  test("the read is told it resumes, and the draft's own cellar is used", async () => {
    const { actor, read } = run({
      confidence: 0.5,
      inCellar: false,
      resumeId: "onb-left",
      draftCellarId: "cellar-b",
    });
    // The page's last-used default lands first, at mount.
    actor.send({ type: "SET_CELLAR", cellarId: "cellar-a" });
    await settled(actor);
    assert.equal(read[0]?.resumed, true);
    assert.equal(actor.getSnapshot().context.cellarId, "cellar-b");
  });

  test("a cellar the page pinned stays pinned", async () => {
    const { actor } = run({
      confidence: 0.5,
      resumeId: "onb-left",
      draftCellarId: "cellar-b",
    });
    await settled(actor);
    assert.equal(actor.getSnapshot().context.cellarId, "cellar-1");
  });

  test("a fresh run is not a resume", async () => {
    const { actor, read } = run({ confidence: 0.5 });
    await settled(actor);
    assert.equal(read[0]?.resumed ?? false, false);
  });
});

describe("the router's answer reaches the label read (F-6, FR-3)", () => {
  const reads = async (
    ...shots: { routedItemType?: ApiItemType | null }[]
  ): Promise<FetchDefaultsInput[]> => {
    const read: FetchDefaultsInput[] = [];
    const machine = OnboardingMachine.provide({
      actors: {
        fetchDefaults: fromPromise(
          async ({
            input,
          }: {
            input: FetchDefaultsInput;
          }): Promise<DefaultValuesResult> => {
            read.push(input);
            return {
              defaults: labelRead,
              itemOnboardingId: "onb",
              confidence: 1,
            };
          },
        ),
        searchCatalog: fromPromise(async (): Promise<CatalogMatch | null> => {
          return null;
        }),
      },
    });
    for (const shot of shots) {
      const actor = createActor(machine, {
        input: {
          urqlClient: {} as Client,
          navigate: { push: () => {} },
          cellarId: "c",
          itemType: "WINE",
        },
      });
      actor.start();
      actor.send({
        type: "COMPLETE",
        frontLabel: "data:x",
        frontLabelFileId: "routed-file",
        ...shot,
      });
      await settled(actor);
      actor.stop();
    }
    return read;
  };

  test("a routed label's kind, or the router's unsure null, goes to the read", async () => {
    const [sure, unsure] = await reads(
      { routedItemType: "BEER" },
      { routedItemType: null },
    );
    assert.equal(sure?.routedItemType, "BEER");
    assert.equal(unsure?.routedItemType, null);
  });

  test("H-43: the read is told the cellar the bottle is going into", async () => {
    const [read] = await reads({});
    assert.equal(read?.cellarId, "c");
  });

  test("a shot no router saw sends no answer, so the read asks", async () => {
    const [unrouted] = await reads({});
    assert.ok(unrouted !== undefined);
    assert.equal("routedItemType" in unrouted, false);
  });
});
