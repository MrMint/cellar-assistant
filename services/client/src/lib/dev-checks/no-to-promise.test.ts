/**
 * No hand-rolled request plumbing in components — unless it says why.
 *
 * `client.query(…).toPromise()` in a component is where every race this
 * client has had lives: fifteen components tracked `endCursor` by hand, eleven
 * appended pages by hand, and only four gated which answer could land, so a
 * "Load more" in flight across a filter change appended the old filter's rows
 * and cursor to the new list, and a double click rendered a page twice. The
 * paging ones now go through `usePagedConnection` (`src/lib/paging/`), which
 * owns the gate; mutations go through urql's `useMutation`.
 *
 * What is left is imperative on purpose — a poll, a search run on submit, a
 * map that re-reads on every pan — and each such file is listed in
 * {@link EXEMPT} with how many calls it makes and why a hook does not fit.
 * The count is exact, so a new `.toPromise()` in an exempt file is a failure
 * too: somebody should look at whether it is gated before it lands. The shape
 * is `services/api`'s `NO_SURFACE`: the reason is the point.
 *
 *   bun run --filter @cellar-assistant/client test
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const COMPONENTS = fileURLToPath(new URL("../../components", import.meta.url));

type Exemption = { readonly calls: number; readonly reason: string };

/**
 * Files under `src/components/` that may call `.toPromise()`, keyed by path
 * relative to it. Every entry's requests are gated — by `createLatestOnly`
 * or an effect's `cancelled` flag — and the reason says which.
 */
const EXEMPT: Readonly<Record<string, Exemption>> = {
  "cellar/FinishedDiary.tsx": {
    calls: 1,
    reason:
      "Select all in the Finished diary pages every finished bottle, once, " +
      "on a tap: nothing is drawn from it, only ticked. The button is off " +
      "while it reads, so there is never a second one.",
  },
  "cellar/list/read-entries.ts": {
    calls: 1,
    reason:
      "What became of a batch's bottles once it has ended: every page of its " +
      "entries, before the list is narrowed to them. Each caller's `live` " +
      "(its effect's flag) drops a late answer.",
  },
  "cellar/list/useListAdd.ts": {
    calls: 1,
    reason:
      "After an Undo of Add to list whose answer was lost, the retry says the " +
      "history has moved: one read of the list's redo step tells whether the " +
      "first try did it. The hook's busy flag (`working`) is the gate, so " +
      "there is never a second one.",
  },
  "cellar/list/useSelectActs.ts": {
    calls: 1,
    reason:
      "Which bottles a stopped or failed batch changed, asked when it ends " +
      "so the rest stay ticked, and again every 2 s until answered. Its " +
      "effect's `live` flag drops a late answer.",
  },
  "capture/batch/capture-deps.ts": {
    calls: 7,
    reason:
      "MC-captures' per-photo writes run from the batch queue, not a hook: " +
      "the catalog match, addItemToCellar, the draft save, and Undo's " +
      "removeItemFromCellar, reopenDraft and count save. The queue is the gate: it runs at most 3 reads, " +
      "settles each answer only onto its own row id, and Undo runs once per " +
      "filed row. " +
      "The seventh is sent as the page goes, to put the bottle in and close " +
      "its draft: nothing reads its answer, so none can land late.",
  },
  "capture/sure-place.ts": {
    calls: 3,
    reason:
      "`useSurePlace()` reads as `useWhere()` does, through the urql context " +
      "directly: a picked place's kind, the places around a fix, and which " +
      "of the nearest few are the viewer's. Each is inside an effect whose " +
      "`live` flag drops a stale answer.",
  },
  "capture/where.ts": {
    calls: 4,
    reason:
      "MC-where's `useWhere()` reads through the urql context directly, " +
      "not `useQuery`: the shell draws ＋ (which calls it) in trees with no " +
      "urql provider — the kit gallery, markup tests — where `useQuery` " +
      "throws. Four gated reads, each inside an effect whose `live` flag " +
      "drops a stale answer: the writable-cellars read (F-12, once per " +
      "client), the 150 m `mapBrowse` box (once per cookie position), and " +
      "the is-it-yours place read for its nearest few (F-13).",
  },
  "drafts/NeedsDetailsScreen.tsx": {
    calls: 3,
    reason:
      "R-101: one network-only read of the draft None of these left, awaited " +
      "before its pane opens as a form. One object, taken into its own row " +
      "by id, and the pane's answers are held while it is on its way. A " +
      "chip's page is read on the press and merged by id, each chip keeping " +
      "its own place. An open draft that left the list is read again by id.",
  },
  "drafts/StayedDialog.tsx": {
    calls: 2,
    reason:
      "What an Undo left in, read once per opening: a counter drops the " +
      "answer of a batch opened before this one, and each draft is read by id.",
  },
  "drafts/useFinishMany.ts": {
    calls: 4,
    reason:
      "The summary after READY_CHANGED, the chooser's pages (a counter drops " +
      "an older answer, rows merge by id), and a set's batch until it settles " +
      "with what its Undo left in: both outlive the page, so no hook can.",
  },
  "drafts/useRefused.ts": {
    calls: 2,
    reason:
      "R-404: the drafts a batch could not add, read only once it has ended " +
      "with failures: one page of at most 25 failed entries, then each of " +
      "their drafts by id. A counter drops the answer of an older read.",
  },
  "item/parts/pane-refresh.tsx": {
    calls: 1,
    reason:
      "F-156: `paneQuery`, the desktop pane's `PageQuery`, walks the item " +
      "page's lists past their first 100 through the browser client, as the " +
      "server page walks them through apiServerQuery. Its one caller is " +
      "ItemPane's effect, whose `live` flag drops the answer for an item " +
      "the pane has since moved past.",
  },
  "map/actions.ts": {
    // 13 since X27's `resubmitPlace` — another submit-driven write.
    calls: 13,
    reason:
      "The old map server actions as client functions (82450ad1's " +
      "map/actions.ts, place-actions.ts, menuScanning.ts): the map machine's " +
      "fetch (geocode → placeSearch, or mapBrowse walked page by page to the " +
      "500-feature limit) runs one at a time and xstate drops the answer of a " +
      "fetch it re-entered past; the form's geocode/Google/duplicate reads, " +
      "the deep-link read and the scan-status poll are one-shots whose " +
      "callers carry a `cancelled` flag; the G21 details pre-fill is a " +
      "one-shot per pick whose caller keeps only the latest pick's answer " +
      "(a request counter in CreatePlaceForm); the rest are submit-driven " +
      "writes.",
  },
  "tier-list/AddEntryModal.tsx": {
    calls: 2,
    reason:
      "The picker runs one search on submit (items, or places for a place " +
      "list) and shows one page of candidates to pick from; there is no list " +
      "to page. Both are behind one `searchGate`, so a resubmit retires the " +
      "search before it.",
  },
  "home/AiJobWatcher.tsx": {
    calls: 1,
    reason:
      "X10's job watcher polls `me.aiJobs` (one bounded list, never paged) " +
      "with network-only reads, one at a time: the next poll is scheduled " +
      "only after the last one answered, a `running` flag the effect's " +
      "cleanup clears drops any answer that lands after it, and it stops when " +
      "nothing runs. A poll is a loop over one small set, not a list to page.",
  },
  "pour/PourSheet.tsx": {
    calls: 1,
    reason:
      "VC-3: one network-only read of one bottle's level, not a list. As the " +
      "sheet opens it sits in an effect whose `live` flag drops a stale " +
      "answer; before a pour's single resend it is awaited inside that " +
      "write, which a hook can't do.",
  },
  "recipe/editor/useRecipeJob.ts": {
    calls: 1,
    reason:
      "Polls one recipe-reading job (photo or pasted text, X15) to a terminal " +
      "state with network-only reads in an effect whose cleanup sets " +
      "`cancelled`; a poll is a loop over one object, not a list.",
  },
  "recipe/useRecipePhotoJob.ts": {
    calls: 1,
    reason:
      "Polls one recipe-photo job to a terminal state with network-only reads " +
      "in an effect whose cleanup sets `cancelled`; a poll is a loop over one " +
      "object, not a list. (The capture surface's Recipe mode, X06; the Bar's " +
      "own composer polls through recipe/editor/useRecipeJob.ts.)",
  },
  "common/OnboardingWizard/actors/closeOnboarding.ts": {
    calls: 1,
    reason:
      "An xstate promise actor spawned once the catalogue match is filed: " +
      "one idempotent closeItemOnboarding per wizard, fire-and-forget " +
      "bookkeeping whose answer nothing reads — there is no list, and no " +
      "newer request for it to race.",
  },
  "capture/which-one/unsaved.ts": {
    calls: 1,
    reason:
      "LB28: one network-only read of the drink an add was filed onto, after " +
      "the write, to say once what of the typed form it didn't take. It ends " +
      "in a toast about that one add, so no newer answer can be overwritten.",
  },
  "capture/which-one/add-batch.ts": {
    calls: 1,
    reason:
      'Q1: one add, undo or "Make it 6" of a batch asks for that batch by id, ' +
      "network-only and bounded, until it stands still. A loop over one " +
      "object, awaited inside the press that wrote it, not a list to page.",
  },
  "common/OnboardingWizard/actors/createItem.ts": {
    calls: 4,
    reason:
      "The onboarding save as one sequence: confirm, a network-only poll until " +
      "the outbox has written the item (bounded by a deadline), then " +
      "ensureBarcode + linkBarcodeItem for a typed code. Each step needs the " +
      "previous one's answer; nothing here is a list, and the form's submit " +
      "is the only caller, so there is nothing for a newer request to race.",
  },
  "common/OnboardingWizard/strip-answers.ts": {
    calls: 1,
    reason:
      "`Add` on the strip after a new drink's check-in: one network-only read " +
      "of the item its draft became, just before the bottle is filed. The " +
      "caller's `createLatestOnly` (one per photo) drops an older tap's " +
      "answer, and nothing is filed from it.",
  },
  "common/OnboardingWizard/draft-bottles.ts": {
    calls: 1,
    reason:
      "R-32: one network-only read of a draft's status and reopen count, " +
      "awaited just before its bottles are filed or its form opens. One " +
      "object, not a list; a repeated add asks for the same bottle ids, so " +
      "there is nothing for a newer request to race.",
  },
  "common/OnboardingWizard/finished-draft.ts": {
    calls: 2,
    reason:
      "R-47: a finished draft's bottles, looked up by id, and the item it " +
      "made. Network-only reads, each one object. The screen that shows them " +
      "takes the newest answer only (`runLatest`), and Add reads again " +
      "before it files, with the draft's own bottle ids.",
  },
  "common/OnboardingWizard/actors/fetchDefaults.ts": {
    calls: 1,
    reason:
      "An xstate promise actor (the restored OnboardingMachine's `analyze`): " +
      "one startItemOnboarding per invocation, and xstate drops the result of " +
      "an actor whose state has been left, which is the gate. X05 tracks it " +
      "by session id in `captureDrafts`, so a remount or a resume adopts the " +
      "read in flight instead of sending a second one.",
  },
  "common/OnboardingWizard/actors/searchByBarcode.ts": {
    calls: 1,
    reason:
      "An xstate promise actor (`searching`): one barcode(code) lookup per " +
      "scan, network-only, read once to choose a next state — not a list to " +
      "page, and the machine drops an answer for a state it has left.",
  },
  "common/OnboardingWizard/actors/searchByImage.ts": {
    calls: 1,
    reason:
      "An xstate promise actor (`searchingByImage`, G32): one " +
      "itemSearch(imageFileId) per display photo, network-only, read once to " +
      "choose a next state — the same shape as searchByBarcode beside it.",
  },
  "common/OnboardingWizard/actors/searchCatalog.ts": {
    calls: 1,
    reason:
      "An xstate promise actor (`matching`, N19): one itemSearch(text) over " +
      "the name read, network-only, read once to choose quick review or the " +
      "form — the same shape as searchByImage, and the machine drops the " +
      "answer of a state it has left.",
  },
  "common/OnboardingWizard/actors/uploadItemImage.ts": {
    calls: 1,
    reason:
      "attachItemImage after the presigned upload, inside the `uploadImage` / " +
      "`addItemToCellar` promise actors; one call per photo, whose answer is " +
      "the image id the next step needs.",
  },
};

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    if (!/\.tsx?$/.test(entry) || /\.test\.tsx?$/.test(entry)) return [];
    return [path];
  });

/** `.toPromise()` call sites per file, read from the AST (comments excluded). */
const toPromiseCalls = (): Map<string, number[]> => {
  const found = new Map<string, number[]>();
  for (const file of sourceFiles(COMPONENTS)) {
    const text = readFileSync(file, "utf8");
    if (!text.includes("toPromise")) continue;
    const source = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.ESNext,
      true,
      file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const lines: number[] = [];
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "toPromise"
      ) {
        lines.push(
          source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    if (lines.length > 0) found.set(relative(COMPONENTS, file), lines);
  }
  return found;
};

describe("no .toPromise() in src/components/** outside the exemptions", () => {
  const calls = toPromiseCalls();

  test("no unlisted component calls .toPromise()", () => {
    const unlisted = [...calls]
      .filter(([file]) => !Object.hasOwn(EXEMPT, file))
      .map(([file, lines]) => `${file}:${lines.join(",")}`);
    assert.deepEqual(
      unlisted,
      [],
      "Page a list with usePagedConnection (src/lib/paging/use-paged-connection.ts), " +
        "run a mutation with urql's useMutation, or — if neither fits — gate the " +
        "request (src/lib/latest-only.ts) and add the file to EXEMPT with a reason.",
    );
  });

  test("every exempt file makes exactly the calls it declares", () => {
    const drifted = Object.entries(EXEMPT).flatMap(([file, { calls: n }]) => {
      const actual = calls.get(file)?.length ?? 0;
      return actual === n ? [] : [`${file}: declares ${n}, has ${actual}`];
    });
    assert.deepEqual(
      drifted,
      [],
      "A new call in an exempt file needs the same look the first ones got — is " +
        "it gated? A call that went away should take its count (or entry) with it.",
    );
  });

  test("every exemption gives a real reason", () => {
    const lazy = Object.entries(EXEMPT)
      .filter(([, { reason }]) => reason.trim().length < 80)
      .map(([file]) => file);
    assert.deepEqual(lazy, []);
  });
});
