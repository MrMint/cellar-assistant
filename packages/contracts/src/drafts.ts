/**
 * `DraftsCollectionActor(viewerId)` — SV-B (L6, L30).
 *
 * The viewer's saved "Needs details" drafts: `item_onboardings` rows of
 * theirs at `NEEDS_DETAILS`, listed and counted per cellar (or across all of
 * them), plus `Item.unconfirmedFields` — the guesses on items the viewer
 * created that they never accepted or edited.
 *
 * Drafts are per account and owner-only, like every onboarding (§2.1): a
 * viewer only ever reads their own rows, so naming another person's cellar
 * answers that viewer's drafts aimed at it — none — and says nothing about the
 * cellar. A draft is not a cellar item until its floor is met (L6), so the
 * cellar's count is this count, not a `cellar_items` one.
 */
import type { ActorDescriptor } from "./actors.ts";
import type { Ctx } from "./ctx.ts";
import type { DraftNeed, ToFinishSummaryDto } from "./draft-needs.ts";
import { ITEM_TYPE_SPECS } from "./item-types.ts";
import type { ItemRef, ItemType } from "./items.ts";
import type { ItemOnboardingDto } from "./onboarding.ts";

/** `items.ts`' own check, without bringing that module into the browser. */
const isItemType = (value: string): value is ItemType =>
  Object.hasOwn(ITEM_TYPE_SPECS, value);

export type NeedsDetailsArgs = {
  /** One cellar's drafts; absent or `null` for all the viewer's. */
  readonly cellarId?: string | null;
};

/** qa2 PR 2: `toFinish`, narrowed to what the drafts still need. */
export type ToFinishArgs = NeedsDetailsArgs & {
  /** Drafts with one of these needs; absent or `null` for any. */
  readonly needs?: readonly DraftNeed[] | null;
  /** `true` the ready ones, `false` the others; absent or `null` for both. */
  readonly ready?: boolean | null;
};

/**
 * MC-whichone (H-44): the catalogue items a label read looked like, kept on
 * the onboarding so a read that matched several can ask "Which one?" later.
 *
 * Stored in `item_onboardings.defaults` under this reserved key, beside the
 * read's other meta key (`fieldConfidence`), rather than in a column of its
 * own: the candidates are part of what the read proposes, and a column would
 * need the generated `tables.ts` (handed off; see the capbe PR). The key is
 * written only by `ItemOnboardingActor` and never reaches a client inside
 * `defaults`: `readDefaultsOf` takes it out, and `onboardingCandidatesOf`
 * reads it.
 *
 * - absent: no catalogue lookup ran (an older row, or a read with no name);
 * - `[]`: the lookup found nothing, or the owner answered "None of these";
 * - one entry: the read matched one item (the sure path, RA-2);
 * - two to four: `WHICH_ONE`.
 */
export const CATALOG_CANDIDATES_KEY = "catalogCandidates";

/**
 * C-1 (FR-18): the kind the owner chose for a read that named none, kept in
 * `item_onboardings.defaults` under this reserved key by `saveDraft`. The
 * read's own record (`raw_defaults`, `detectedItemType`) stays what the model
 * said; this says the person has answered "What is it?", so the row stops
 * being `UNKNOWN_KIND`. Like {@link CATALOG_CANDIDATES_KEY} it is not part
 * of the read: `hasRead` skips it and `readDefaultsOf` takes it out.
 */
export const CHOSEN_ITEM_TYPE_KEY = "chosenItemType";

/** The kind the owner chose for this row (C-1), or `null` when none was. */
export const chosenItemTypeOf = (defaults: unknown): ItemType | null => {
  const value = parsedObject(defaults)?.[CHOSEN_ITEM_TYPE_KEY];
  return typeof value === "string" && isItemType(value) ? value : null;
};

/**
 * F-209: how many times this session's finish was undone (`reopenDraft`), kept
 * in `item_onboardings.defaults` under this reserved key. `confirm` mints the
 * item id from it, so a draft finished, undone and finished again creates its
 * own item from the fields as they now stand, instead of a no-op `create` of
 * the first one. Not part of the read, like the keys above.
 */
export const FINISHES_UNDONE_KEY = "finishesUndone";

/** How many finishes of this session were undone (F-209); 0 when none. */
export const finishesUndoneOf = (defaults: unknown): number => {
  const value = parsedObject(defaults)?.[FINISHES_UNDONE_KEY];
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : 0;
};

/**
 * FR-2 (CC-4): `true` when the duplicate check answered for this read, kept in
 * `item_onboardings.defaults` under this reserved key beside
 * {@link CATALOG_CANDIDATES_KEY}. Only then is a candidate's `confidence` the
 * decider's probability that it is the same item; otherwise (no decider, no
 * photo, a degraded call, an older row) it is name closeness, and the client
 * keeps its name-closeness behaviour: no "Is this it?", no Sure/Likely words.
 */
export const DUPLICATE_CHECKED_KEY = "duplicateChecked";

/** Whether the duplicate check answered for this read (FR-2); `false` when absent. */
export const duplicateCheckedOf = (defaults: unknown): boolean =>
  parsedObject(defaults)?.[DUPLICATE_CHECKED_KEY] === true;

/**
 * At or above this probability the duplicate check is sure: `NONE` clears the
 * candidates, and one candidate is the "Is this it?" offer (RA-2, L6).
 */
export const DUPLICATE_SURE = 0.9;

/**
 * qa2 PR 2 (D13): `true` on an imported row that named no kind. The column
 * can't be empty, so the row is stored as a wine, and this says nobody chose
 * that. `draftNeedOf` answers `NO_KIND` from it until a kind is chosen
 * ({@link CHOSEN_ITEM_TYPE_KEY}); `toFinishReasonOf` stays `UNFINISHED`, a
 * reason every client has.
 */
export const UNKNOWN_KIND_KEY = "unknownKind";

/** Whether this row's kind is only the column's filler (D13). */
export const isKindUnknown = (defaults: unknown): boolean =>
  parsedObject(defaults)?.[UNKNOWN_KIND_KEY] === true &&
  chosenItemTypeOf(defaults) === null;

/**
 * R-566: the catalogue items its owner turned down for this draft, by None of
 * these or Not this. They are not offered for it again.
 */
export const REFUSED_ITEMS_KEY = "refusedItemIds";

/** The item this draft's barcode was given to, kept so Undo can take it back. */
const CODE_GIVEN_KEY = "codeGivenTo";

/** The catalogue item this draft was filed onto. */
const FILED_ONTO_KEY = "filedOnto";

/** The keys in `defaults` that are not the read's own proposal. */
const RESERVED_DEFAULTS_KEYS: readonly string[] = [
  CATALOG_CANDIDATES_KEY,
  CHOSEN_ITEM_TYPE_KEY,
  FINISHES_UNDONE_KEY,
  DUPLICATE_CHECKED_KEY,
  UNKNOWN_KIND_KEY,
  REFUSED_ITEMS_KEY,
  CODE_GIVEN_KEY,
  FILED_ONTO_KEY,
];

/** The most candidates one onboarding keeps and `ItemOnboarding.candidates` shows. */
export const ONBOARDING_CANDIDATES_MAX = 4;

/**
 * One look-alike: an item the read may be, and how likely it is the same item
 * (0–1) — the duplicate check's probability when {@link duplicateCheckedOf}
 * says it ran on this read, name closeness otherwise.
 */
export type OnboardingCandidateDto = {
  readonly item: ItemRef;
  readonly confidence: number;
};

/** What `resolveOnboardingCandidate` did: the session now, and the item picked. */
export type ResolveOnboardingResultDto = {
  readonly onboarding: ItemOnboardingDto;
  /** The candidate the owner picked; `null` for "None of these". */
  readonly item: ItemRef | null;
};

const UUID_SHAPE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const parsedObject = (defaults: unknown): Record<string, unknown> | null => {
  let value: unknown = defaults;
  if (typeof defaults === "string") {
    try {
      value = JSON.parse(defaults);
    } catch {
      return null;
    }
  }
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
};

/**
 * The stored candidates, sanitised: each a known kind, a uuid and a finite
 * confidence clamped to 0–1, no item twice, at most
 * {@link ONBOARDING_CANDIDATES_MAX}. `null` when no lookup was stored.
 * Takes `defaults` as the DTO's JSON string or as the column's object.
 */
export const storedCandidatesOf = (
  defaults: unknown,
): OnboardingCandidateDto[] | null => {
  const object = parsedObject(defaults);
  const raw = object?.[CATALOG_CANDIDATES_KEY];
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const out: OnboardingCandidateDto[] = [];
  for (const entry of raw) {
    if (out.length === ONBOARDING_CANDIDATES_MAX) break;
    if (typeof entry !== "object" || entry === null) continue;
    const { type, id, confidence } = entry as Record<string, unknown>;
    if (typeof type !== "string" || !isItemType(type)) continue;
    if (typeof id !== "string" || !UUID_SHAPE.test(id)) continue;
    const key = `${type}:${id.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const level =
      typeof confidence === "number" && Number.isFinite(confidence)
        ? Math.min(1, Math.max(0, confidence))
        : 0;
    out.push({ item: { type, id: id.toLowerCase() }, confidence: level });
  }
  return out;
};

/** {@link storedCandidatesOf}, with "no lookup" read as none. */
export const onboardingCandidatesOf = (
  defaults: unknown,
): OnboardingCandidateDto[] => storedCandidatesOf(defaults) ?? [];

/**
 * The read's own proposal: `defaults` without {@link CATALOG_CANDIDATES_KEY}
 * or {@link CHOSEN_ITEM_TYPE_KEY}, as JSON. What `ItemOnboarding.defaults` answers, so the form never sees the
 * candidates as a field it cannot hold.
 */
export const readDefaultsOf = (defaults: string | null): string | null => {
  if (defaults === null) return null;
  const object = parsedObject(defaults);
  if (object === null) return defaults;
  if (!RESERVED_DEFAULTS_KEYS.some((key) => key in object)) return defaults;
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(object).filter(
        ([key]) => !RESERVED_DEFAULTS_KEYS.includes(key),
      ),
    ),
  );
};

/**
 * The duplicate check is sure the read is one known item: it ran on this read
 * ({@link duplicateCheckedOf}) and left exactly one candidate at or above
 * {@link DUPLICATE_SURE}. The client's "Is this it?" (FR-1, FR-3).
 */
export const isSureMatch = (defaults: unknown): boolean => {
  const candidates = onboardingCandidatesOf(defaults);
  return (
    duplicateCheckedOf(defaults) &&
    candidates.length === 1 &&
    (candidates[0]?.confidence ?? 0) >= DUPLICATE_SURE
  );
};

/**
 * The read matched several items, or the duplicate check is sure of one
 * ({@link isSureMatch}, FR-3: "Is this it?"), and the owner has not answered.
 */
export const isWhichOne = (
  row: Pick<ItemOnboardingDto, "status" | "defaults"> &
    Partial<Pick<ItemOnboardingDto, "source">>,
): boolean =>
  (row.status === "NEEDS_DETAILS" || row.status === "COMPLETED") &&
  (onboardingCandidatesOf(row.defaults).length >=
    // R-121: an import keeps look-alikes only for a row it was unsure of, so
    // even one is a question. A label read's single look-alike is its match.
    (row.source === "import" ? 1 : 2) ||
    isSureMatch(row.defaults));

/**
 * MC-tofinish (L17, L25, L26): why a row blocks landing, one reason each,
 * first match wins:
 * - `FAILED_PHOTO`: a `FAILED` onboarding with a front-label photo and no
 *   later row of the viewer's for the same image (L26). A failed row with no
 *   photo is an abandoned capture and never lists.
 * - `WHICH_ONE` (MC-whichone): the read matched two to four catalogue items
 *   ({@link CATALOG_CANDIDATES_KEY}), or the duplicate check is sure of one
 *   (FR-3, "Is this it?"), and the owner has not picked one. A
 *   `NEEDS_DETAILS` row, or a `COMPLETED` one: a capture read left at "Which
 *   one?" is blocking without the person having pressed Finish later. Ahead
 *   of `UNKNOWN_KIND` because picking a candidate answers the kind too; "None
 *   of these" clears the candidates and leaves the row to the reasons below.
 * - `UNKNOWN_KIND`: a read happened (`defaults` is a non-empty object), it
 *   named no kind (`detectedItemType` is null), and the owner has not chosen
 *   one since ({@link CHOSEN_ITEM_TYPE_KEY}, C-1).
 * - `UNFINISHED`: any other saved draft (`NEEDS_DETAILS`): "Finish later" is
 *   the person's own choice not to land it yet (L25).
 *
 * A missing optional field never adds a row of its own (RA-11): the bottle
 * page's check card asks for it once the draft lands.
 */
export const TO_FINISH_REASONS = [
  "FAILED_PHOTO",
  "WHICH_ONE",
  "UNKNOWN_KIND",
  "UNFINISHED",
] as const;
export type ToFinishReason = (typeof TO_FINISH_REASONS)[number];

/** A To finish row: the viewer's onboarding, and why it blocks landing. */
export type ToFinishRowDto = ItemOnboardingDto & {
  readonly reason: ToFinishReason;
  /**
   * qa2 PR 2: `draftNeedOf`, except that a cellar its owner may no longer add
   * to counts as no cellar, which the row alone can't say. `toFinish` always
   * sets it.
   */
  readonly need?: DraftNeed | null;
};

/**
 * True when a read left something in `defaults` (a non-empty object), the
 * stored candidates aside: they are the catalogue's answer, not the read's.
 */
const hasRead = (defaults: string | null): boolean => {
  const object = parsedObject(defaults);
  return (
    object !== null &&
    Object.keys(object).some((key) => !RESERVED_DEFAULTS_KEYS.includes(key))
  );
};

/**
 * The reason a row is To finish, or `null` when it is not one. `failedListed`
 * says whether a `FAILED` row passes L26's test (a photo, and no later row of
 * the viewer's for the same image), which needs the other rows to answer.
 */
export const toFinishReasonOf = (
  row: Pick<ItemOnboardingDto, "status" | "defaults" | "detectedItemType"> &
    Partial<Pick<ItemOnboardingDto, "source">>,
  failedListed: boolean,
): ToFinishReason | null => {
  if (row.status === "FAILED") return failedListed ? "FAILED_PHOTO" : null;
  if (isWhichOne(row)) return "WHICH_ONE";
  if (row.status !== "NEEDS_DETAILS") return null;
  if (
    hasRead(row.defaults) &&
    row.detectedItemType === null &&
    chosenItemTypeOf(row.defaults) === null
  ) {
    return "UNKNOWN_KIND";
  }
  return "UNFINISHED";
};

/**
 * L73 / FR-7: one of the viewer's own menu scans with match suggestions still
 * to confirm (§2.2's pending: neither accepted nor rejected). To finish draws
 * it as "N menu matches to confirm · <place>", verb Confirm, opening the
 * scan's matches page (IA § 5).
 */
export type ToFinishMenuMatchDto = {
  readonly menuScanId: string;
  /** The scan's place, when it has one. */
  readonly placeId: string | null;
  readonly placeName: string | null;
  /** Pending suggestions on the scan, at least 1. */
  readonly count: number;
  /** When the newest of them was suggested (ISO 8601): the row's day. */
  readonly latestAt: string;
};

export type DraftsCollectionActorInterface = {
  /**
   * MC-tofinish: the viewer's To finish rows, newest first — every
   * `NEEDS_DETAILS` row, each `FAILED` row L26 lists, and each `COMPLETED`
   * row still at "Which one?" (MC-whichone) — each with its reason. One cellar's (rows aimed at it), or all of them.
   */
  toFinish(ctx: Ctx, args: ToFinishArgs): Promise<readonly ToFinishRowDto[]>;
  /** qa2 PR 2: what is ready to go in, and what the rest need. */
  toFinishSummary(ctx: Ctx): Promise<ToFinishSummaryDto>;
  /**
   * How many rows To finish lists: `toFinish`'s, plus one per
   * `toFinishMenuMatches` scan when no cellar is named (a scan is aimed at no
   * cellar, so one cellar's count is its drafts alone; L73). Never
   * `unconfirmedBottleCount` (L2).
   */
  toFinishCount(ctx: Ctx, args: NeedsDetailsArgs): Promise<number>;
  /**
   * L73: the viewer's own menu scans with pending match suggestions, one
   * entry per scan, newest suggestion first. Never another person's scan.
   */
  toFinishMenuMatches(ctx: Ctx): Promise<readonly ToFinishMenuMatchDto[]>;
  /** Deprecated alias of `toFinish` (L27): the same rows. */
  needsDetails(
    ctx: Ctx,
    args: NeedsDetailsArgs,
  ): Promise<readonly ItemOnboardingDto[]>;
  /** Deprecated alias of `toFinishCount` (L27): the same count. */
  needsDetailsCount(ctx: Ctx, args: NeedsDetailsArgs): Promise<number>;
  /**
   * Aligned to `items`: for each, the fields the label read guessed
   * (`defaults.fieldConfidence`) less the ones the person confirmed, from the
   * onboarding that created it. Empty for an item the viewer did not create,
   * or one made without a read. At most `REVERSE_EDGE_MAX_PARENTS` items.
   */
  unconfirmedFields(
    ctx: Ctx,
    items: readonly ItemRef[],
  ): Promise<readonly (readonly string[])[]>;
  /**
   * F-76: how many of the viewer's bottles — not empty, open or sealed, in
   * any cellar they created or co-own — are of an item they created whose
   * `unconfirmedFields` is not empty. Home's "n to check".
   */
  unconfirmedBottleCount(ctx: Ctx): Promise<number>;
};

export const DraftsCollectionActorDescriptor: ActorDescriptor<DraftsCollectionActorInterface> =
  {
    actorType: "DraftsCollectionActor",
    category: "collection",
    methods: {
      toFinish: {},
      toFinishCount: {},
      toFinishSummary: {},
      toFinishMenuMatches: {},
      needsDetails: {},
      needsDetailsCount: {},
      unconfirmedFields: {},
      unconfirmedBottleCount: {},
    },
  };
