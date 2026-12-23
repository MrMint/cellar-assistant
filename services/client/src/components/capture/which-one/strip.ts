/**
 * The capture strip's model (Capture-Camera `.qbar`, J-24): one entry per
 * photo taken this visit, and the words the strip, its thumbs and the Photos
 * sheet say about them. Plain functions, no React (`strip.test.ts`).
 *
 * One vocabulary with To finish (Capture-Camera § Rules sibling boards keep):
 * status words `Which one?`, `What is it?`, `New`, `Failed`, `Reading`,
 * `Added`; actions `Finish`, `Add new`, `Retake`, `Undo`.
 */
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { itemTypeLabel } from "@/components/cellar-api/itemTypes";
import { unitCount } from "@/components/item/add-to-cellar";

export type StripStatus =
  /** C2: a sure match that waits at a bar: Check in, or Add? */
  | "answer"
  | "which"
  /** Decisions G: one look-alike, likely the same item (`Is this it?`). */
  | "isthis"
  | "what"
  | "new"
  | "failed"
  | "reading"
  /** Decisions I: the router has the photo (`Reading the photo`). */
  | "routing"
  | "waiting"
  | "added";

export type StripEntry = {
  /** The onboarding session's id, or a local one for a photo never sent. */
  id: string;
  status: StripStatus;
  /** The item's name (added), the read's name, or its maker (which). */
  name?: string;
  /** The photo as taken (a data URL), for the thumb. */
  photo?: string;
  /** The kind, once known: the thumb's glyph with no photo, and New's line. */
  itemType?: ApiItemType;
  /** New's line after the kind: the maker (`New · Geuze · Boon`). */
  maker?: string;
  /** The cellar its bottle goes into. Absent: none, so no bottle. */
  cellarId?: string;
  /** Added: that cellar's name. */
  cellarName?: string;
  /** Added: bottles of it in that cellar now, this one counted. */
  bottles?: number;
  /** Q1: the batch this add ran as; Undo and "Make it 6" name it. */
  batchId?: string;
  /** Q1: how many this add put in (`bottles` counts all of them there). */
  count?: number;
  /** Added: the item's page. */
  href?: string;
  /** The one tap that adds or takes back is in flight (ADD-56). */
  busy?: boolean;
  /**
   * Decisions I: the router placed this photo (a label it found, or one it
   * could not tell), so its words carry the sparkle.
   */
  routed?: boolean;
  /** The photo's uploaded file, once the router has it: read, not re-sent. */
  fileId?: string;
  /**
   * Failed: why it read nothing. Absent is "Too blurry to read"; F-63: a
   * reader that failed or was unreachable says "Couldn't read the label".
   */
  reason?: string;
  /** VF-9: the label read says this is a menu: its sheet offers Menu. */
  menu?: boolean;
};

/** R-38: "Added" is only said of a bottle that went into a cellar. */
const inCellar = (entry: StripEntry): boolean =>
  entry.cellarId !== undefined ||
  entry.cellarName !== undefined ||
  entry.bottles !== undefined;

/** What is unanswered, asks, reading, added: strip, thumbs and sheet agree. */
const RANK: Record<StripStatus, number> = {
  answer: -1,
  which: 0,
  isthis: 0,
  what: 0,
  new: 0,
  failed: 0,
  reading: 1,
  routing: 1,
  waiting: 1,
  added: 2,
};

/**
 * Waits on the person: a match to answer, asks, a New not yet added, and a
 * failed photo.
 */
export const isToFinish = (entry: StripEntry): boolean =>
  RANK[entry.status] <= 0;

/** The entries in strip order; the order taken within each group. */
export const stripOrder = (
  entries: readonly StripEntry[],
): readonly StripEntry[] =>
  entries
    .map((entry, index) => ({ entry, index }))
    .sort(
      (a, b) =>
        RANK[a.entry.status] - RANK[b.entry.status] || a.index - b.index,
    )
    .map(({ entry }) => entry);

/** Bottles, not photos: a photo that put six in counts six. */
const bottlesAdded = (entries: readonly StripEntry[]): number =>
  entries
    .filter((entry) => entry.status === "added" && inCellar(entry))
    .reduce((sum, entry) => sum + (entry.count ?? 1), 0);

const counted = (entries: readonly StripEntry[]) => ({
  toAnswer: entries.filter((entry) => entry.status === "answer").length,
  toFinish: entries.filter((entry) => RANK[entry.status] === 0).length,
  reading: entries.filter(
    (entry) => entry.status === "reading" || entry.status === "routing",
  ).length,
  waiting: entries.filter((entry) => entry.status === "waiting").length,
  added: bottlesAdded(entries),
  saved: entries.filter((e) => e.status === "added" && !inCellar(e)).length,
});

/**
 * The strip's one sum: `2 to answer`, else `2 to finish`, else `n waiting`
 * (offline, ADD-53), else `n reading`, else `n added`. A photo still reading or waiting to send
 * is never counted as to finish.
 */
export const stripSum = (entries: readonly StripEntry[]): string => {
  const { toAnswer, toFinish, reading, waiting, added, saved } =
    counted(entries);
  if (toAnswer > 0) return `${toAnswer} to answer`;
  if (toFinish > 0) return `${toFinish} to finish`;
  if (waiting > 0) return `${waiting} waiting`;
  if (reading > 0) return `${reading} reading`;
  return added === 0 && saved > 0 ? `${saved} saved` : `${added} added`;
};

/** The Photos sheet's count line: `2 to finish · 2 reading · 2 added`. */
export const countLine = (entries: readonly StripEntry[]): string => {
  const { toAnswer, toFinish, reading, waiting, added, saved } =
    counted(entries);
  return [
    toAnswer > 0 ? `${toAnswer} to answer` : null,
    toFinish > 0 ? `${toFinish} to finish` : null,
    waiting > 0 ? `${waiting} waiting` : null,
    reading > 0 ? `${reading} reading` : null,
    added > 0 ? `${added} added` : null,
    saved > 0 ? `${saved} saved` : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");
};

export const STATUS_WORD: Record<StripStatus, string> = {
  answer: "Not saved yet",
  which: "Which one?",
  isthis: "Is this it?",
  what: "What is it?",
  new: "New",
  failed: "Failed",
  reading: "Reading",
  routing: "Reading",
  waiting: "Waiting",
  added: "Added",
};

/** "6 beers": what an added photo put in, for the strip and its row. */
export const addedCount = (entry: StripEntry): string | null =>
  entry.status !== "added" || !inCellar(entry)
    ? null
    : entry.itemType === undefined
      ? `${entry.count ?? 1} ${(entry.count ?? 1) === 1 ? "bottle" : "bottles"}`
      : unitCount(entry.itemType, entry.count ?? 1);

/** The entry's word: one with no bottle was saved, not added (R-38). */
export const statusWord = (entry: StripEntry): string =>
  entry.status === "added" && !inCellar(entry)
    ? "Saved"
    : STATUS_WORD[entry.status];

/** The Photos sheet's line under a name: `6 beers · Added`. */
export const rowStatus = (entry: StripEntry): string =>
  [addedCount(entry), statusWord(entry)]
    .filter((part) => part !== null)
    .join(" · ");

/** What the lead line and a sheet row offer, at most one each. */
export type StripAction = "finish" | "add-new" | "undo" | "retake" | null;

export type LeadLine = {
  /** The name line; absent for a photo with nothing read. */
  name: string | null;
  status: string;
  action: StripAction;
  /** The status is the AI's claim (`✦ Couldn’t tell`): drawn with the sparkle. */
  fromAi?: boolean;
};

/**
 * The lead line for the last result (Capture-Camera § The rule for a read).
 * The shutter is the retake, so a failed photo's line has no action.
 */
export const leadLine = (entry: StripEntry): LeadLine => {
  switch (entry.status) {
    case "answer":
      // Two buttons, not one: `offers`.
      return {
        name: entry.name ?? null,
        status: [newKind(entry), entry.maker]
          .filter((part) => part !== undefined && part !== "")
          .join(" · "),
        action: null,
      };
    case "added":
      // No bottle, so nothing to take back.
      if (!inCellar(entry)) {
        return {
          // VI-7: the name can be cut short, the words can't.
          name: entry.name ?? null,
          status: "Saved, not in a cellar",
          action: null,
        };
      }
      return {
        name: entry.name ?? null,
        status:
          entry.cellarName === undefined
            ? "Added"
            : `Added to ${entry.cellarName}`,
        action: "undo",
      };
    case "new":
      return {
        name: entry.name ?? null,
        status: ["New", newKind(entry), entry.maker]
          .filter((part) => part !== undefined && part !== "")
          .join(" · "),
        action: "add-new",
      };
    case "which":
      return {
        name: entry.maker ?? entry.name ?? null,
        status: "Which one?",
        action: "finish",
      };
    case "isthis":
      return {
        name: "Is this it?",
        status: entry.name ?? "",
        action: "finish",
      };
    case "what":
      if (entry.routed === true) {
        return {
          name: "What is it?",
          status: COULDNT_TELL,
          action: "finish",
          fromAi: true,
        };
      }
      if (entry.menu === true) {
        return {
          name: LOOKS_LIKE_MENU,
          status: "What is it?",
          action: "finish",
        };
      }
      return {
        name: entry.name ?? null,
        status: "What is it?",
        action: "finish",
      };
    case "failed":
      return {
        name: null,
        status: entry.reason ?? "Too blurry to read",
        action: null,
      };
    case "reading":
      return {
        name: null,
        status:
          entry.routed === true && entry.itemType !== undefined
            ? `Reading the label · ${itemTypeLabel(entry.itemType)}`
            : "Reading the label",
        action: null,
      };
    case "routing":
      return { name: null, status: "Reading the photo", action: null };
    case "waiting":
      return { name: null, status: "Waiting to send · Offline", action: null };
  }
};

const newKind = (entry: StripEntry): string | undefined =>
  entry.itemType === undefined ? undefined : itemTypeLabel(entry.itemType);

/** VF-9: a menu read in Label mode, on the strip and over its sheet. */
export const LOOKS_LIKE_MENU = "Looks like a menu";

/** The router's ask, under `What is it?` (with the sparkle). */
export const COULDNT_TELL = "Couldn’t tell";

/** A failed photo's second line: what to do, since the shutter retakes. */
export const FAILED_HINT = "Shoot it again";

/** VF-10: the same line where there is no camera to shoot with. */
export const FAILED_HINT_NO_CAMERA = "Choose another photo or type it";

/** A Photos sheet row's action (`Retake` drops a failed photo). */
export const rowAction = (entry: StripEntry): StripAction =>
  entry.status === "failed" ? "retake" : leadLine(entry).action;

/** A button of the second row (Check-in-from-add): more than one a photo. */
export type StripOffer = "check-in" | "add" | "add-new";

/** Check in left, Add right, always; which one is filled is the caller's. */
export const offers = (entry: StripEntry): readonly StripOffer[] =>
  entry.status === "answer"
    ? ["check-in", "add"]
    : entry.status === "new"
      ? ["check-in", "add-new"]
      : [];

/** L4-13: a Photos sheet row's name, "Photo 3 of 6, reading". */
export const rowLabel = (
  position: number,
  total: number,
  entry: StripEntry,
): string =>
  `Photo ${position} of ${total}, ${rowStatus(entry).replace(" · ", " ").toLowerCase()}`;
