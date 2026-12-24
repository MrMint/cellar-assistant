/**
 * What the file import keeps in this tab (`useKeptDraft`): the file as read,
 * what was picked for its rows, and the import it became. A page closed
 * half-way opens on it again, and sends the same rows under the same id, which
 * the server stores once however often they come.
 */
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { ImportBottleRow } from "@/lib/api/batch";
import type { Field } from "./columns";
import type { Sheet } from "./parse";
import type { KindPick, Picks, RowPick, YearPick } from "./sort";

export type LoadedFile = {
  fileName: string;
  sheet: Sheet;
  map: Field[];
  /** Columns whose field is a guess ("Check this"). */
  guessed: readonly number[];
  picks: Picks;
  /** "Add the 40 you have too". */
  addHave: boolean;
};

/** A row you have, left out of an import: it can still be added alone. */
export type LeftOutRow = {
  row: ImportBottleRow;
  itemType: ApiItemType | null;
  /** "6 in Home Cellar", "In To finish". */
  why: string;
  /** It would go to To finish, not in. */
  toFinish: boolean;
};

export type Run = {
  id: string;
  cellarId: string;
  rows: ImportBottleRow[];
  leftOut: LeftOutRow[];
  /** Rows whose name no draft can hold, by their number in the file. */
  tooLong: number[];
  /** The server has it: it goes on by itself from here. */
  started: boolean;
};

export type KeptFile = {
  file: LoadedFile;
  cellarId: string | null;
  run: Run | null;
};

const VERSION = 1;

export const keepFile = ({ file, cellarId, run }: KeptFile) => ({
  version: VERSION,
  cellarId,
  run,
  file: {
    ...file,
    picks: {
      kinds: [...file.picks.kinds],
      years: [...file.picks.years],
      rows: [...file.picks.rows],
    },
  },
});

type Stored = {
  version: number;
  cellarId: string | null;
  run: Run | null;
  file: Omit<LoadedFile, "picks"> & {
    picks: {
      kinds: [number, KindPick][];
      years: [number, YearPick][];
      /** Not in one kept before rows could be left out. */
      rows?: [number, RowPick][];
    };
  };
};

/** Null for something another version of this screen kept. */
export function fileKept(stored: unknown): KeptFile | null {
  const kept = stored as Partial<Stored> | null;
  if (
    kept?.version !== VERSION ||
    !Array.isArray(kept.file?.sheet?.rows) ||
    !Array.isArray(kept.file.picks?.kinds)
  )
    return null;
  const { file, cellarId = null, run = null } = kept as Stored;
  return {
    cellarId,
    run,
    file: {
      ...file,
      picks: {
        kinds: new Map(file.picks.kinds),
        years: new Map(file.picks.years),
        rows: new Map(file.picks.rows ?? []),
      },
    },
  };
}
