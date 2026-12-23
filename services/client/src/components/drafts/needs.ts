/**
 * J-8 · To finish (RA-1, RA-11, Add-bottle "What a To finish row can be"):
 * what kind of row each saved draft is, the one thing it waits on, and the
 * write that lands it.
 *
 * A draft's needs are only what blocks landing: the server's floor at
 * confirm (`requireItemAttributes`): a name, a wine's style and vintage
 * answer, a spirit's type. It is the form's floor too (`needs.test.ts` holds
 * the two together for every kind). A guessed or missing optional field (maker,
 * strength, origin) never queues a row (RA-2, RA-11); the bottle's page asks
 * it once on its check card. So a draft with no needs left always confirms.
 *
 * Pure — `needs.test.ts`.
 */
import {
  DRAFT_KINDS,
  type DraftFields,
  type DraftKindSpec,
  fieldsOf,
  type Need,
  needsOf,
} from "@cellar-assistant/contracts/draft-needs";
import { itemAttributeSpec } from "@cellar-assistant/contracts/item-types";
import { waitsAt } from "@/components/capture/waits-at";
import { formatCount } from "@/components/cellar/list/model";
import {
  type ApiItemType as ItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import {
  containerCountLabel,
  typeWords,
} from "@/components/drink-log/type-words";
import {
  formatBeerStyle,
  formatEnum,
  formatSakeType,
  formatSpiritType,
  formatTeaCategory,
  formatWineStyle,
} from "@/utilities/formatters";

// What blocks a draft is the server's to say too, so both read one function.
export { type DraftFields, fieldsOf, type Need, needsOf };

/** MC-tofinish: why a row blocks landing (`ItemOnboarding.toFinishReason`). */
export type ToFinishReason =
  "FAILED_PHOTO" | "UNKNOWN_KIND" | "WHICH_ONE" | "UNFINISHED";

/** What the server says a draft still needs (`ItemOnboarding.need`). */
export type DraftNeed =
  | "PHOTO"
  | "SEVERAL_MATCHES"
  | "NO_NAME"
  | "CHECK_NAME"
  | "NO_KIND"
  | "NO_YEAR"
  | "NO_CELLAR";

/** Finish-many's words for each. A failed photo counts as No name (LB15). */
export const NEED_WORDS: Readonly<Record<DraftNeed, string>> = {
  PHOTO: "No name",
  SEVERAL_MATCHES: "Several matches",
  NO_NAME: "No name",
  CHECK_NAME: "Check the name",
  NO_KIND: "No kind",
  NO_YEAR: "No year",
  NO_CELLAR: "No cellar",
};

const isOneMatch = (draft: Pick<Draft, "matchCount">): boolean =>
  draft.matchCount === 1;

/**
 * The kind a No kind row surely has (it lacks only its style), else null. A
 * wine is sure only once the server says so: a row with no kind is stored as
 * one (R-570).
 */
export const sureKind = (
  draft: Pick<Draft, "itemType" | "reason" | "kindUnknown">,
): ItemType | null =>
  draft.kindUnknown === true ||
  draft.reason === "UNKNOWN_KIND" ||
  (draft.itemType === "WINE" && draft.kindUnknown !== false)
    ? null
    : draft.itemType;

/**
 * LB55: nobody has said its kind (an imported row is stored as a wine): it is
 * asked first, with none chosen.
 */
export const asksKind = (
  draft: Pick<Draft, "reason" | "kindUnknown">,
): boolean => draft.reason === "UNKNOWN_KIND" || draft.kindUnknown === true;

/** What a draft with no name is called. */
export const namelessTitle = (
  draft: Pick<Draft, "itemType" | "reason" | "kindUnknown">,
): string => (asksKind(draft) ? "New item" : newTitle(draft.itemType));

/**
 * A need's words for the drafts that have it: one match isn't several, and a
 * drink of a known kind lacks its style.
 */
export const needWords = (
  need: DraftNeed,
  drafts: readonly Draft[],
): string => {
  const all = (are: (draft: Draft) => boolean) =>
    drafts.length > 0 && drafts.every(are);
  if (need === "SEVERAL_MATCHES" && all(isOneMatch)) return "One match";
  if (need === "NO_KIND" && all((draft) => sureKind(draft) !== null))
    return "No style";
  return NEED_WORDS[need];
};

/** What a draft that asks for its drink asks. */
export const whichWords = (draft: Pick<Draft, "matchCount">): string =>
  isOneMatch(draft) ? "Is this it?" : STATUS.which;

/** F-79: `PHOTO`, nothing on it to read; `READER`, the reader failed. */
export type ReadFailure = "PHOTO" | "READER";

/**
 * F-79 (WALK-A-R2-1): a failed row says why, worded as the camera does
 * (`unreadableReason`): "Too blurry to read" only when the photo was the
 * problem; a reader that failed or could not be reached, or a read stored
 * before the reason was kept, is "Couldn't read the label", so nobody is
 * told to retake a photo that was fine.
 */
export const failedTitle = (failure: ReadFailure | null | undefined): string =>
  failure === "PHOTO" ? "Too blurry to read" : "Couldn't read the label";

/**
 * CAPTURE-11: a photo the reader never got to (the hourly limit, a reader
 * that was down). Nothing is wrong with the photo, so the row waits, and its
 * verb reads the stored photo again.
 */
export const waitsToRead = (draft: {
  readonly reason?: ToFinishReason | null;
  readonly readFailure?: ReadFailure | null;
  readonly imageId: string | null;
}): boolean =>
  draft.reason === "FAILED_PHOTO" &&
  draft.readFailure === "READER" &&
  draft.imageId !== null;

export type VintageAnswer = "VINTAGE" | "NON_VINTAGE" | "UNANSWERED";

/** A saved draft, as the list reads it (`NeedsDetailsDraft`). */
export type Draft = {
  readonly id: string;
  readonly itemType: ItemType;
  readonly cellarId: string | null;
  /** VH-11: "Don't add to a cellar", picked. No cellar alone is nobody's pick. */
  readonly noCellar?: boolean;
  readonly displayName: string | null;
  readonly displayMaker: string | null;
  readonly draftFields: unknown;
  readonly confirmedFields: readonly string[];
  readonly vintageAnswer: VintageAnswer;
  readonly imageId: string | null;
  /** MC-tofinish: why the row blocks landing (H-14). */
  readonly reason?: ToFinishReason | null;
  /** Null: it is ready. Undefined: the server hasn't said. */
  readonly need?: DraftNeed | null;
  /** Its kind only fills the column: nobody chose it, no read named it. */
  readonly kindUnknown?: boolean;
  /** YC-15: how many drinks it may be, when it asks which. */
  readonly matchCount?: number | null;
  /** F-79: why a failed read failed (`ItemOnboarding.readFailure`). */
  readonly readFailure?: ReadFailure | null;
  /** How sure its label read was; null when none found anything. */
  readonly confidence?: number | null;
  /** When the draft last changed (ISO): the status line's "when". */
  readonly updatedAt?: string | null;
  /** CAPTURE-13: how many bottles it lands as; one when nobody said. */
  readonly quantity?: number;
  /** When its photo was taken. */
  readonly photoTakenAt?: string | null;
  /** Where. `waits`: a bar and the like, so it may be a check-in (LB31). */
  readonly place?: {
    readonly id: string;
    readonly name: string;
    readonly waits: boolean;
  } | null;
  /** VM-2: its name was typed on this page, not read from the server. */
  readonly nameTyped?: boolean;
  /** Other details here are this page's own: an add of them didn't land. */
  readonly detailsTyped?: boolean;
};

/**
 * A draft's photo. A read that failed keeps only the label it was sent
 * (`imageId` is set once a draft is saved), and Try again reads that one.
 */
export const photoOf = (node: {
  readonly imageId: string | null;
  readonly frontLabelImageId?: string | null;
  readonly toFinishReason: ToFinishReason | null;
}): string | null =>
  node.imageId ??
  (node.toFinishReason === "FAILED_PHOTO"
    ? (node.frontLabelImageId ?? null)
    : null);

/** A draft as the API answers it (`NeedsDetailsDraft`). */
export const draftOf = (
  node: Omit<Draft, "imageId" | "reason" | "place"> & {
    readonly place?: {
      readonly id: string;
      readonly name: string;
      readonly displayName?: string | null;
      readonly primaryCategory: string | null;
    } | null;
    readonly imageId: string | null;
    readonly frontLabelImageId?: string | null;
    readonly toFinishReason: ToFinishReason | null;
    readonly imageUrl?: string | null;
  },
): Draft & { readonly imageUrl: string | null } => ({
  id: node.id,
  itemType: node.itemType,
  cellarId: node.cellarId ?? null,
  noCellar: node.noCellar === true,
  displayName: node.displayName ?? null,
  displayMaker: node.displayMaker ?? null,
  draftFields: node.draftFields,
  confirmedFields: node.confirmedFields,
  vintageAnswer: node.vintageAnswer,
  imageId: photoOf(node),
  imageUrl: node.imageUrl ?? null,
  reason: node.toFinishReason ?? null,
  need: node.need,
  kindUnknown: node.kindUnknown,
  matchCount: node.matchCount ?? null,
  readFailure: node.readFailure ?? null,
  confidence: node.confidence ?? null,
  updatedAt: node.updatedAt,
  quantity: node.quantity,
  photoTakenAt: node.photoTakenAt ?? null,
  place:
    node.place == null
      ? null
      : {
          id: node.place.id,
          name: node.place.displayName ?? node.place.name,
          waits: waitsAt(node.place.primaryCategory),
        },
});

/** What a kind must have, with the form's words for it. */
type KindSpec = Omit<DraftKindSpec, "styleKey"> & {
  /** "Brewery": the maker field's label for this kind. */
  readonly maker: string;
  /** The style attribute's key, its label as the form says it, its words. */
  readonly style: {
    readonly key: string;
    readonly label: string;
    readonly words: (value: string) => string;
  };
};

const words =
  (format: (value: string) => string | null | undefined) =>
  (value: string): string =>
    format(value) ?? value;

type KindWords = {
  readonly maker: string;
  readonly label: string;
  readonly words: (value: string) => string;
};

const KIND_WORDS: Readonly<Record<ItemType, KindWords>> = {
  BEER: {
    maker: "Brewery",
    label: "Style",
    words: words(formatBeerStyle),
  },
  WINE: {
    maker: "Winery",
    label: "Style",
    words: words(formatWineStyle),
  },
  SPIRIT: {
    maker: "Distillery",
    label: "Type",
    words: words(formatSpiritType),
  },
  COFFEE: {
    maker: "Roaster",
    label: "Roast level",
    words: words(formatEnum),
  },
  SAKE: {
    maker: "Brewery",
    label: "Type",
    words: words(formatSakeType),
  },
  TEA: {
    maker: "Maker",
    label: "Category",
    words: words(formatTeaCategory),
  },
};

export const kindSpec = (type: ItemType): KindSpec => {
  const { styleKey, styleRequired, vintage } = DRAFT_KINDS[type];
  const { maker, label, words } = KIND_WORDS[type];
  return {
    maker,
    style: { key: styleKey, label, words },
    styleRequired,
    vintage,
  };
};

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

/**
 * A row's kind, from its reason and what it still needs. `which` (a read
 * that matched several), `what` (unsure of the name or the kind, or a typed
 * draft with no name), `new` (a named thing the catalog does not hold, not
 * yet answered), `failed` (a photo the read could not use).
 */
export type RowKind = "which" | "what" | "new" | "failed";

export const kindOf = (
  reason: ToFinishReason | null | undefined,
  needs: readonly Need[],
): RowKind => {
  if (reason === "WHICH_ONE") return "which";
  if (reason === "FAILED_PHOTO") return "failed";
  if (reason === "UNKNOWN_KIND" || needs.includes("name")) return "what";
  return "new";
};

/** The status word, one vocabulary with the camera. */
export const STATUS: Readonly<Record<RowKind, string>> = {
  which: "Which one?",
  what: "What is it?",
  new: "New",
  failed: "Failed",
};

/**
 * The row's one verb (Add-bottle `finVm`, FR-11). A `New` row read from a
 * label whose floor is met adds as it is ("Add new"); a typed draft, or one
 * that still needs something, opens the draft ("Finish"). `read` is false
 * for a typed draft (no photo): the board's `sureRead` is never a typed one.
 */
export const verbOf = (
  kind: RowKind,
  needs: readonly Need[],
  read = true,
): string => {
  switch (kind) {
    case "failed":
      return "Retake";
    case "new":
      return needs.length === 0 && read ? "Add new" : "Finish";
    case "what":
    case "which":
      return "Finish";
  }
};

/**
 * W1-9 (FR-11): the row's accessible name. F-30 (QACHECK-3): given `when`,
 * the row's day as the screen prints it (`whenLabel`, "" before the browser
 * knows the day), it is the row's visible text in order (title, detail,
 * status, day), so a screen reader hears what a sighted person reads and
 * voice control matches it; the board's "Retake" follows a failed photo.
 * Without `when` it is the board's shorter name, which drops the day: the
 * caller (`NeedsDetailsScreen`) moves to the first form in its own stream.
 */
export const rowAria = (
  row: {
    readonly kind: RowKind;
    readonly title: string;
    readonly detail?: string;
    readonly status: string;
    readonly verb?: string;
  },
  when?: string,
  /**
   * F-73 (QACHECK-1): the verb drawn inside the row's own button ("Finish",
   * "Retake"), so the name ends with it as the screen does and "click
   * Finish" in voice control matches. Omit it where the verb is a separate
   * button (desktop, "Add new").
   */
  verb?: string,
): string => {
  if (when === undefined) {
    switch (row.kind) {
      case "failed":
        return `${row.title}. ${row.verb ?? "Retake"}`;
      case "which":
        return `${row.title}, which one is it`;
      case "new":
      case "what":
        return `${row.title}, ${row.status}`;
    }
  }
  const seen = [row.title, row.detail ?? "", row.status, when]
    .filter((part) => part !== "")
    .join(", ");
  if (row.kind === "failed") return `${seen}. ${row.verb ?? "Retake"}`;
  return verb === undefined || verb === "" ? seen : `${seen}, ${verb}`;
};

/** The verb's accessible name (`finVm`'s `actAria`). */
export const verbAria = (row: {
  readonly kind: RowKind;
  readonly title: string;
  readonly verb: string;
}): string => {
  switch (row.kind) {
    case "failed":
      return row.verb === "Try again"
        ? "Try again: read this photo"
        : "Retake this photo";
    case "which":
      return "Finish: say which one it is";
    case "new":
    case "what":
      return row.verb === "Add new"
        ? `Add new · ${row.title}`
        : `Finish ${row.title}`;
  }
};

/** Row order: `Which one?`, then drafts newest first, then failed. */
const KIND_ORDER: Readonly<Record<RowKind, number>> = {
  which: 0,
  what: 1,
  new: 1,
  failed: 2,
};

/** The rows in the board's order; the server's newest-first order within. */
export const orderRows = <R extends { readonly kind: RowKind }>(
  rows: readonly R[],
): R[] =>
  rows
    .map((row, index) => ({ row, index }))
    .sort(
      (a, b) =>
        KIND_ORDER[a.row.kind] - KIND_ORDER[b.row.kind] || a.index - b.index,
    )
    .map(({ row }) => row);

const DAY_MS = 24 * 60 * 60 * 1000;

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/**
 * A status line's "when": `Today`, `Yesterday`, `n days ago` up to six, then
 * a date (`Nov 24`, with the year when it is not this one). C-2 (FR-17): the
 * viewer's own calendar days, so the screen calls it only in the browser,
 * after mount, with `lib/clock`'s now (the fixture day under board-shot);
 * before that `now` is null and there is no day to print (""). No
 * `toLocale*`.
 */
export const whenLabel = (
  iso: string | null | undefined,
  now: number | null,
): string => {
  if (now === null) return "";
  if (iso === null || iso === undefined) return "Today";
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return "Today";
  const today = new Date(now);
  // Local midnight to local midnight; `Date.UTC` of the local fields keeps a
  // DST day from reading 23 or 25 hours long.
  const dayOf = (d: Date) =>
    Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((dayOf(today) - dayOf(then)) / DAY_MS);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  const date = `${MONTHS[then.getMonth()]} ${then.getDate()}`;
  return then.getFullYear() === today.getFullYear()
    ? date
    : `${date}, ${then.getFullYear()}`;
};

/** "New · Today", or the status alone before the browser knows the day. */
export const statusLine = (status: string, when: string): string =>
  when === "" ? status : `${status} · ${when}`;

/**
 * L73 (FR-7): one of the viewer's scans with matches still to confirm, as
 * To finish draws it (IA § 5): "2 menu matches to confirm · <place>", verb
 * Confirm, opening that scan's matches page.
 */
export type MenuMatch = {
  readonly menuScanId: string;
  readonly placeName: string | null;
  readonly count: number;
  /** ISO: when the newest suggestion came, the row's day. */
  readonly latestAt: string;
};

export const menuMatchTitle = (match: MenuMatch): string => {
  const what = `${match.count} menu ${match.count === 1 ? "match" : "matches"} to confirm`;
  const place = match.placeName?.trim() ?? "";
  return place === "" ? what : `${what} · ${place}`;
};

/**
 * F-73 (QACHECK-1): the menu-match row's name is its visible text in order:
 * the title, "Menu" and its day (`whenLabel`, "" before the browser knows
 * it), then the verb, "Confirm".
 */
export const menuMatchAria = (match: MenuMatch, when: string): string =>
  [menuMatchTitle(match), "Menu", when, "Confirm"]
    .filter((part) => part !== "")
    .join(", ");

/** The scan's own page, where its matches are confirmed. */
export const menuMatchHref = (match: MenuMatch): string =>
  `/map/scans/${encodeURIComponent(match.menuScanId)}`;

/** `240 drinks`, over every cellar; `· 1 reading` as in {@link countLine}. */
export const drinksLine = (count: number, reading: number): string =>
  [
    ...(count > 0
      ? [`${formatCount(count)} ${count === 1 ? "drink" : "drinks"}`]
      : []),
    ...(reading > 0 ? [`${reading} reading`] : []),
  ].join(" · ");

/** `5 to finish`, and `· 1 reading` while a label is still being read. */
export const countLine = (count: number, reading: number): string =>
  reading > 0
    ? `${count} to finish · ${reading} reading`
    : `${count} to finish`;

export type DraftRow = {
  readonly draft: Draft;
  readonly fields: DraftFields;
  /** What blocks landing (the floor). */
  readonly needs: readonly Need[];
  readonly kind: RowKind;
  /** The name line: the name, else the maker, else "New wine". */
  readonly title: string;
  /** The meta line: "Beer · Geuze · Boon", what the draft does know. */
  readonly detail: string;
  /** R-108: its kind is known, so the meta line starts with its word. */
  readonly kindKnown: boolean;
  /** "Which one?", "What is it?", "New", "Failed". */
  readonly status: string;
  /** The trailing verb: "Finish", "Add new", "Retake". */
  readonly verb: string;
  /**
   * The name is in question: missing, or read but never confirmed. The
   * draft sheet is titled "New wine" and asks it with `Check this`.
   */
  readonly nameInQuestion: boolean;
};

/** "New wine": the draft sheet's title while the name is in question. */
export const newTitle = (type: ItemType): string => `New ${type.toLowerCase()}`;

export const rowOf = (draft: Draft): DraftRow => {
  const fields = fieldsOf(draft.draftFields);
  const spec = kindSpec(draft.itemType);
  const needs = needsOf(draft.itemType, fields, draft.vintageAnswer);
  const kind = kindOf(draft.reason, needs);
  const waits = waitsToRead(draft);
  const name = fields.name ?? text(draft.displayName);
  const maker = fields.brandName ?? text(draft.displayMaker);
  const style = fields.attributes?.[spec.style.key];
  const title =
    kind === "failed"
      ? waits
        ? "Photo not read yet"
        : failedTitle(draft.readFailure)
      : (name ?? maker ?? namelessTitle(draft));
  // An imported row with no kind is stored as a wine, as is a wine with no
  // style: neither says "Wine", since nobody may have.
  const kindKnown =
    kind !== "failed" &&
    draft.reason !== "UNKNOWN_KIND" &&
    !(draft.need === "NO_KIND" && sureKind(draft) === null);
  const asked = draft.need ?? null;
  return {
    draft,
    fields,
    needs,
    kind,
    title,
    kindKnown,
    detail:
      kind === "failed"
        ? asked === null
          ? ""
          : "Photo"
        : [
            kindKnown ? itemTypeLabel(draft.itemType) : null,
            typeof style === "string" ? spec.style.words(style) : null,
            maker !== title ? maker : null,
            (draft.quantity ?? 1) > 1 && draft.noCellar !== true
              ? containerCountLabel(draft.itemType, draft.quantity ?? 1)
              : null,
          ]
            .filter(
              (part): part is string => part !== null && part !== undefined,
            )
            .join(" · "),
    status: waits
      ? "Waiting"
      : asked === null
        ? kind === "which"
          ? whichWords(draft)
          : STATUS[kind]
        : needWords(asked, [draft]),
    // What the server says it needs is never added as it is.
    verb: waits
      ? "Try again"
      : verbOf(kind, needs, draft.imageId !== null && asked === null),
    nameInQuestion:
      name === undefined || !draft.confirmedFields.includes("name"),
  };
};

/** What the person typed in the draft sheet, per need. */
export type Edits = {
  name?: string;
  style?: string;
  /** A year, or "NV" for no vintage. */
  vintage?: number | "NV" | null;
  /**
   * F-37: "Suggested" chips the person tapped in the pane, by path
   * (`country`, `brandName`, `attributes.style`): written and confirmed.
   */
  suggested?: Readonly<Record<string, string>>;
};

/** True when the person typed or picked anything. */
export const hasEdits = (edits: Edits): boolean =>
  (edits.name?.trim() ?? "") !== "" ||
  (edits.style?.trim() ?? "") !== "" ||
  (edits.vintage !== undefined && edits.vintage !== null) ||
  Object.keys(edits.suggested ?? {}).length > 0;

export type FinishPlan = {
  /** `SaveDraftInput`, less the id. */
  readonly save: {
    readonly cellarId: string | null;
    readonly fields: DraftFields;
    readonly confirmedFields: string[];
    readonly vintageAnswer: VintageAnswer;
    readonly quantity?: number;
  };
  /** Nothing blocks it: the draft can land as a bottle. */
  readonly complete: boolean;
  /** What still blocks it after the edits. */
  readonly needs: readonly Need[];
  /** VM-2: the name is this page's own, so Add sends it. */
  readonly nameTyped: boolean;
};

/**
 * R-191: what of a drink's details goes along to another kind: only what both
 * answer alike. A wine's style is no beer's, and sake and tea share `category`
 * but none of its words. The server drops the same (`saveDraft`).
 */
export const goesAlong = (
  from: ItemType,
  to: ItemType,
  key: string,
): boolean => {
  const was = itemAttributeSpec(from, key);
  const now = itemAttributeSpec(to, key);
  return (
    was !== undefined &&
    now !== undefined &&
    was.kind === now.kind &&
    JSON.stringify(was.vocabulary) === JSON.stringify(now.vocabulary)
  );
};

/** R-191: the draft as another kind, with what {@link goesAlong}. */
export const draftAs = <D extends Draft>(draft: D, type: ItemType): D => {
  if (type === draft.itemType) return draft;
  const along = (key: string) => goesAlong(draft.itemType, type, key);
  const { attributes, ...fields } = fieldsOf(draft.draftFields);
  const kept = Object.entries(attributes ?? {}).filter(([key]) => along(key));
  return {
    ...draft,
    itemType: type,
    draftFields: {
      ...fields,
      ...(kept.length === 0 ? {} : { attributes: Object.fromEntries(kept) }),
    },
    confirmedFields: draft.confirmedFields.filter(
      (key) =>
        itemAttributeSpec(draft.itemType, key) === undefined || along(key),
    ),
    vintageAnswer: along("vintage") ? draft.vintageAnswer : "UNANSWERED",
  };
};

/**
 * The write for the draft sheet: the draft's fields with the person's edits
 * over them, the edited fields marked confirmed, and whether nothing blocks
 * it so it can land. Blank edits change nothing.
 */
export const finishPlan = (draft: Draft, edits: Edits): FinishPlan => {
  const type = draft.itemType;
  const spec = kindSpec(type);
  const fields = fieldsOf(draft.draftFields);
  const attributes: Record<string, unknown> = { ...(fields.attributes ?? {}) };
  const confirmed = new Set(draft.confirmedFields);
  let vintageAnswer = draft.vintageAnswer;

  const name = edits.name?.trim();
  const nameTyped =
    draft.nameTyped === true || (!!name && name !== fields.name);
  if (name) {
    fields.name = name;
    confirmed.add("name");
  }
  const style = edits.style?.trim();
  if (style) {
    attributes[spec.style.key] = style;
    confirmed.add(spec.style.key);
  }
  if (spec.vintage && edits.vintage !== undefined && edits.vintage !== null) {
    if (edits.vintage === "NV") {
      vintageAnswer = "NON_VINTAGE";
      delete attributes.vintage;
    } else {
      vintageAnswer = "VINTAGE";
      attributes.vintage = `${edits.vintage}-01-01`;
    }
    confirmed.add("vintage");
  }
  for (const [path, value] of Object.entries(edits.suggested ?? {})) {
    const taken = value.trim();
    if (taken === "") continue;
    if (path === "country" || path === "brandName") {
      fields[path] = taken;
      confirmed.add(path);
    } else if (path.startsWith("attributes.")) {
      const key = path.slice("attributes.".length);
      if (key === "" || key === "vintage") continue;
      attributes[key] = taken;
      confirmed.add(key);
    }
  }
  if (Object.keys(attributes).length > 0) fields.attributes = attributes;
  const needs = needsOf(type, fields, vintageAnswer);
  return {
    save: {
      cellarId: draft.cellarId,
      fields,
      confirmedFields: Array.from(confirmed),
      vintageAnswer,
      ...(draft.quantity === undefined ? {} : { quantity: draft.quantity }),
    },
    complete: needs.length === 0,
    needs,
    nameTyped,
  };
};

/**
 * What the person typed or accepted, by form path. Over a label's read only
 * what they confirmed is known to be theirs; with none, all of it is.
 */
export const typedOf = (
  { confidence }: Pick<Draft, "confidence">,
  {
    save: { fields, confirmedFields },
  }: {
    readonly save: {
      readonly fields: DraftFields;
      readonly confirmedFields: readonly string[];
    };
  },
): Record<string, string> => {
  const confirmed = new Set(confirmedFields);
  const { attributes = {}, ...rest } = fields;
  return Object.fromEntries(
    [
      ...Object.entries(rest).map(([key, value]) => [key, key, value] as const),
      ...Object.entries(attributes).map(
        ([key, value]) => [key, `attributes.${key}`, value] as const,
      ),
    ].flatMap(([key, path, value]) =>
      (confidence == null || confirmed.has(key)) &&
      (typeof value === "string" || typeof value === "number")
        ? [[path, String(value)]]
        : [],
    ),
  );
};

/** A count or a name changed on the list, and not saved yet. */
export type Typed = {
  readonly quantity?: number;
  readonly name?: string;
  /** The person is done with the name: left its box, or pressed a button. */
  readonly nameDone?: boolean;
};

/**
 * The draft with what was typed over it: a cleared name is no name, and one
 * still being typed is not confirmed (R-347).
 */
export const withTyped = <D extends Draft>(
  draft: D,
  { quantity = draft.quantity, name, nameDone = false }: Typed,
): D => {
  if (name === undefined) return { ...draft, quantity };
  const typed = name.trim();
  const { name: _before, ...rest } = fieldsOf(draft.draftFields);
  const others = draft.confirmedFields.filter((field) => field !== "name");
  return {
    ...draft,
    quantity,
    nameTyped: true,
    draftFields: typed === "" ? rest : { ...rest, name: typed },
    confirmedFields: typed !== "" && nameDone ? [...others, "name"] : others,
    displayName: typed === "" ? null : typed,
  };
};

/** The draft as it was, to put back on Undo. */
export const restoreInput = (draft: Draft) => ({
  onboardingId: draft.id,
  cellarId: draft.cellarId,
  noCellar: draft.noCellar === true,
  // LB42: what is typed here answers no match.
  fields: { ...fieldsOf(draft.draftFields), noneOfThese: false },
  confirmedFields: [...draft.confirmedFields],
  vintageAnswer: draft.vintageAnswer,
  ...(draft.quantity === undefined ? {} : { quantity: draft.quantity }),
});

/** VM-2: it holds something typed on this page, so a save sends every field. */
export const typedHere = (draft: Draft): boolean =>
  draft.nameTyped === true || draft.detailsTyped === true;

/**
 * `SaveDraftInput` for a new name, count or cellar: only what was changed
 * here, so what the draft was given somewhere else since this page read it
 * stays (WM-5). A typed name goes with its fields, which are saved whole.
 */
export const changedInput = (
  draft: Draft,
  {
    quantity,
    cellarId,
  }: { readonly quantity?: number; readonly cellarId?: string | null },
) => {
  const { fields, confirmedFields, vintageAnswer } = restoreInput(draft);
  return {
    onboardingId: draft.id,
    ...(typedHere(draft) ? { fields, confirmedFields, vintageAnswer } : {}),
    ...(quantity === undefined ? {} : { quantity }),
    ...(cellarId === undefined
      ? {}
      : { cellarId, noCellar: cellarId === null }),
  };
};

/**
 * `ConfirmItemOnboardingInput` from a complete plan. The cellar shown is
 * always named (null is none), so one deleted since is refused rather than
 * filed nowhere (R-1). VM-2: the name goes only when it was typed here, so one
 * the draft was given somewhere else is not written over.
 */
export const confirmInput = (
  plan: FinishPlan,
  cellarId: string | null = plan.save.cellarId,
) => {
  const { fields, confirmedFields, vintageAnswer, quantity } = plan.save;
  const attributes: Record<string, unknown> = { ...(fields.attributes ?? {}) };
  if (vintageAnswer === "NON_VINTAGE") attributes.vintage = null;
  return {
    // R-402: its label photo is the drink's and its bottles', as in a batch.
    keepPhoto: true,
    ...(plan.nameTyped ? { name: fields.name } : {}),
    cellarId,
    // VH-11: picked, so its Undo still says so.
    ...(cellarId === null ? { noCellar: true } : {}),
    ...(fields.brandName === undefined ? {} : { brandName: fields.brandName }),
    ...(fields.country === undefined ? {} : { country: fields.country }),
    ...(fields.description === undefined
      ? {}
      : { description: fields.description }),
    attributes,
    confirmedFields,
    ...(quantity === undefined ? {} : { quantity }),
  };
};

/**
 * "Add a bottle", "Add 3 bottles": the primary, by the draft's count. VN-6:
 * going in no cellar (`into` null), it is the form's "Add to catalog".
 */
export const addWords = (
  draft: Draft,
  into: string | null | undefined,
): string => {
  if (into === null) return "Add to catalog";
  const count = draft.quantity ?? 1;
  return count === 1
    ? `Add a ${typeWords(draft.itemType).container}`
    : `Add ${containerCountLabel(draft.itemType, count)}`;
};

/**
 * R-37: the cellar a draft goes into: its own, unless it is one the person
 * can't add to, which is no cellar. An empty list is one that didn't load, so
 * it says nothing.
 */
export const draftCellarId = (
  draft: { readonly cellarId: string | null },
  addable: readonly { readonly id: string }[],
): string | null =>
  addable.length === 0 || addable.some(({ id }) => id === draft.cellarId)
    ? draft.cellarId
    : null;

/** "Added" is only said of a bottle (R-1), and of how many (YC-12). */
export const addedWords = (
  name: string,
  filed: boolean,
  { itemType, quantity }: { itemType: string; quantity?: number } = {
    itemType: "",
  },
): string => {
  if (!filed) return `Saved ${name}, not in a cellar`;
  const count = quantity ?? 1;
  return count === 1
    ? `Added ${name}`
    : `Added ${containerCountLabel(itemType, count)} of ${name}`;
};
