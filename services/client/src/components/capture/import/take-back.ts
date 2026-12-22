/**
 * CAPTURE-15 · CAPTURE-13: Undo for an add that brought several bottles
 * (an import, or a counted draft finished). The bottles go by id, in one
 * call per {@link IMPORT_BOTTLES_MAX}; one opened, logged or moved since
 * stays where it is, and the words say so.
 */
import { useMutation } from "urql";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { unwrapResult } from "@/lib/api/result";
import { MAX_IMPORT_ROWS } from "./parse";
import { chunk, IMPORT_BOTTLES_MAX } from "./plan";
import {
  TakeBackCellarItemsMutation,
  TakeBackImportDraftsMutation,
} from "./queries";

export type TakenBack = {
  removed: number;
  /** Still in the cellar: opened or logged since. */
  kept: number;
  /** Not in the cellar: moved, or already taken out. */
  missing: number;
  /** H-85: waited for the server to file them, and none ever came. */
  unfiled?: boolean;
};

/** The server files a finished draft's bottles just after it answers. */
const RETRY_MS = 700;
const TRIES = 4;

/** The bottles that didn't come back, and why. */
const stayedWords = ({ kept, missing }: TakenBack, of = ""): string[] => [
  ...(kept === 0
    ? []
    : kept === 1
      ? [`1${of} has been opened or logged, so it stayed.`]
      : [
          `${kept}${of && `${of}s`} have been opened or logged, so they stayed.`,
        ]),
  ...(missing === 0
    ? []
    : [
        `${missing}${of && (missing === 1 ? of : `${of}s`)} had already left the cellar.`,
      ]),
];

/** "Took back 5. 1 has been opened or logged, so it stayed." */
export const takenBackWords = (back: TakenBack): string => {
  const { removed, kept, missing, unfiled = false } = back;
  if (unfiled) {
    return `Couldn’t take ${missing === 1 ? "it" : "them"} back yet. Try again from the cellar in a moment.`;
  }
  return [
    removed > 0 || kept + missing === 0
      ? `Took back ${removed}.`
      : "Nothing was taken back.",
    ...stayedWords(back),
  ].join(" ");
};

/** VF-3: what became of an import's drafts. */
export type TakenBackDrafts = {
  removed: number;
  /** Still there: changed or finished since. */
  kept: number;
  /** Already deleted. */
  missing: number;
};

const counted = (n: number, of: string) => `${n} ${of}${n === 1 ? "" : "s"}`;

/** "Took back 3 bottles and 7 drafts. 1 draft has been changed or finished, so it stayed." */
export const importTakenBackWords = (
  bottles: TakenBack,
  drafts: TakenBackDrafts,
): string => {
  if (drafts.removed + drafts.kept + drafts.missing === 0) {
    return takenBackWords(bottles);
  }
  const took = [
    ...(bottles.removed > 0 ? [counted(bottles.removed, "bottle")] : []),
    ...(drafts.removed > 0 ? [counted(drafts.removed, "draft")] : []),
  ];
  return [
    took.length > 0
      ? `Took back ${took.join(" and ")}.`
      : "Nothing was taken back.",
    ...stayedWords(bottles, " bottle"),
    ...(drafts.kept === 0
      ? []
      : drafts.kept === 1
        ? ["1 draft has been changed or finished, so it stayed."]
        : [
            `${drafts.kept} drafts have been changed or finished, so they stayed.`,
          ]),
    ...(drafts.missing === 0
      ? []
      : [
          `${counted(drafts.missing, "draft")} ${drafts.missing === 1 ? "was" : "were"} already deleted.`,
        ]),
  ].join(" ");
};

/**
 * Takes the named bottles back out, then re-reads the page: the answer names
 * no cellar, so nothing else would tell the shelf or its counts. `null` when
 * the server refused or didn't answer. With `awaitFiling`, a bottle not there
 * yet is asked for again before it is called missing; when none ever came they
 * are `unfiled`, not gone: they may still land in the cellar.
 */
export function useTakeBack(): (
  cellarId: string,
  cellarItemIds: readonly string[],
  options?: { awaitFiling?: boolean },
) => Promise<TakenBack | null> {
  const [, takeBack] = useMutation(TakeBackCellarItemsMutation);
  const refresh = useBackgroundRefresh();
  return async (cellarId, cellarItemIds, { awaitFiling = false } = {}) => {
    const total: TakenBack = { removed: 0, kept: 0, missing: 0 };
    let left = [...cellarItemIds];
    for (let tries = 0; left.length > 0; tries += 1) {
      if (tries > 0) await new Promise((r) => setTimeout(r, RETRY_MS));
      const missing: string[] = [];
      for (const ids of chunk(left, IMPORT_BOTTLES_MAX)) {
        const { data } = await takeBack({ cellarId, cellarItemIds: ids });
        const result = unwrapResult(
          data?.takeBackCellarItems,
          "TakenBackCellarItems",
        );
        if (!result.ok) {
          if (total.removed > 0) refresh();
          return null;
        }
        total.removed += result.data.removedIds.length;
        total.kept += result.data.keptIds.length;
        missing.push(...result.data.missingIds);
      }
      left = missing;
      if (!awaitFiling || tries + 1 >= TRIES) break;
    }
    refresh();
    const unfiled =
      awaitFiling && left.length > 0 && total.removed + total.kept === 0;
    return { ...total, missing: left.length, ...(unfiled ? { unfiled } : {}) };
  };
}

/**
 * VF-3: takes an import's drafts back off To finish; one changed or finished
 * since stays. `null` when the server refused or didn't answer.
 */
export function useTakeBackDrafts(): (
  draftIds: readonly string[],
) => Promise<TakenBackDrafts | null> {
  const [, takeBack] = useMutation(TakeBackImportDraftsMutation);
  const refresh = useBackgroundRefresh();
  return async (draftIds) => {
    const total: TakenBackDrafts = { removed: 0, kept: 0, missing: 0 };
    if (draftIds.length === 0) return total;
    for (const ids of chunk(draftIds, MAX_IMPORT_ROWS)) {
      const { data } = await takeBack({ draftIds: ids });
      const result = unwrapResult(
        data?.takeBackImportDrafts,
        "TakenBackImportDrafts",
      );
      if (!result.ok) {
        refresh();
        return null;
      }
      total.removed += result.data.removedIds.length;
      total.kept += result.data.keptIds.length;
      total.missing += result.data.missingIds.length;
    }
    refresh();
    return total;
  };
}
