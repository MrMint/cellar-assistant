/**
 * CAPTURE-15 · CAPTURE-13: Undo for an add that brought several bottles
 * (an import, or a counted draft finished). The bottles go by id, in one
 * call per {@link IMPORT_BOTTLES_MAX}; one opened, logged or moved since
 * stays where it is, and the words say so.
 */
import { useMutation } from "urql";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { unwrapResult } from "@/lib/api/result";
import { chunk, IMPORT_BOTTLES_MAX } from "./plan";
import { TakeBackCellarItemsMutation } from "./queries";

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

/** "Took back 5. 1 has been opened or logged, so it stayed." */
export const takenBackWords = ({
  removed,
  kept,
  missing,
  unfiled = false,
}: TakenBack): string => {
  if (unfiled) {
    return `Couldn’t take ${missing === 1 ? "it" : "them"} back yet. Try again from the cellar in a moment.`;
  }
  return [
    removed > 0 || kept + missing === 0
      ? `Took back ${removed}.`
      : "Nothing was taken back.",
    kept === 0
      ? null
      : kept === 1
        ? "1 has been opened or logged, so it stayed."
        : `${kept} have been opened or logged, so they stayed.`,
    missing === 0
      ? null
      : missing === 1
        ? "1 had already left the cellar."
        : `${missing} had already left the cellar.`,
  ]
    .filter((part) => part !== null)
    .join(" ");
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
