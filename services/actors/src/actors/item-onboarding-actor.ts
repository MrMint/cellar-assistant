/**
 * `ItemOnboardingActor` — B2 (migration plan §2.1, §1.7, §8.4, §8.5).
 *
 * > **`ItemOnboardingActor(onboardingId)`**
 * > - Owns: `item_onboardings`.
 * > - Methods: `start(type, images)` (AI label/barcode extraction — replaces
 * >   the six `*_defaults` actions and `getItemDefaults`; the AI call runs in
 * >   this actor's turn, which blocks only this onboarding), `defaults`,
 * >   `confirm(itemInput)` → `ItemActor.create` + `BarcodeActor.ensure` +
 * >   `BrandRegistryActor.resolve` + `CellarActor.addItem`, as idempotent
 * >   calls, `reprocess` (system).
 * > - Visibility: owner only.
 *
 * ## Why this actor exists
 *
 * Not to model anything — to contain a slow call. Dapr runs one turn at a time
 * per actor id, so a multi-second vision call inside `UserActor` or `ItemActor`
 * would stall every other operation for that id (§8.5). Onboarding gets its own
 * key so the only thing queued behind the model is the one onboarding it
 * belongs to. The provider is injected (`../lib/item-defaults.ts`), the way
 * `FileActor` injects its storage binding.
 *
 * ## `confirm` is four calls, and the split between them is §8.5's, not a taste
 *
 * §8.5's allowed directions for an entity actor are: `FileActor`,
 * `BudgetActor`, `EmbeddingActor`, `BrandRegistryActor`, `BarcodeActor`
 * synchronously — **and other entity actors only via the outbox**. So:
 *
 * | call | how | why |
 * |---|---|---|
 * | `BarcodeActor.ensure` | synchronous | on §8.5's allow-list; find-or-create |
 * | `BrandRegistryActor.resolve` | synchronous | on §8.5's allow-list; find-or-create by `lower(trim(name))` |
 * | `ItemActor.create` | **outbox** | entity → entity |
 * | `ItemActor.linkBrand` | **outbox** | entity → entity, and must follow `create` |
 * | `CellarActor.addItem` | **outbox** | entity → entity |
 *
 * `outbox.seq` gives the three deliveries their first-attempt order (A7b), and
 * each is idempotent, so a delivery that overtakes its predecessor fails on the
 * foreign key and is simply retried — at-least-once, converging.
 *
 * ## The outbox is a privilege boundary, so `confirm` authorizes three ids
 *
 * Every row above is delivered as `systemCtx`, and every owner gate in this
 * codebase opens with `if (bypassesPolicy(ctx)) return;` — a system delivery
 * has no viewer to authorize, so the far end's check cannot fire. Whatever an
 * authenticated caller can persuade this method to enqueue therefore runs with
 * policy off, and **every caller-supplied id on a row has to be authorized
 * before the row is written**. `confirm` therefore authorizes three things,
 * not one:
 *
 * | id | authorized by | what it would otherwise reach |
 * |---|---|---|
 * | `this.key` | `canSee` (`requireVisible`) | the onboarding itself |
 * | `input.cellarId` | `#requireCellarWriteAccess` | `CellarActor.addItem` on anyone's cellar |
 * | `input.itemId` | `#requireItemNotAnotherUsers` | `ItemActor.linkBrand` on anyone's item |
 *
 * E5a found the second and third unchecked; see each method for its argument.
 * `BarcodeActor.linkItem` is the shape both are modelled on — it is the one
 * pre-existing site that takes a caller-supplied `targetId` and proves the
 * target's ownership *before* enqueuing.
 *
 * ## Idempotency without a new column (§8.4)
 *
 * `confirm` mints **deterministic** ids from the onboarding id, via
 * `derivedUuid` (`../lib/derived-uuid.ts` — hoisted there by C4c; see that
 * module for why the separator it uses matters): `itemId =
 * derivedUuid(onboardingId, "item")`, and each bottle's `draftBottleId`,
 * which the client's own ways of finishing the draft use too (R-32). So even if the short-circuit below is
 * bypassed entirely — a redelivery racing itself, two tabs, a retried
 * mutation — every downstream call addresses the *same* actor id and the same
 * row id, and `ItemActor.create`, `BrandRegistryActor.resolve` and
 * `CellarActor.addItem` are each already idempotent on exactly that. One item,
 * one brand, one cellar item, with no extra bookkeeping table and no
 * `confirmed_item_id` column added to `item_onboardings`.
 */

import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type {
  ActorCategory,
  BatchDraftResult,
  BatchEntryCode,
  BatchJson,
  ClaimDraftInput,
  ClaimDraftResult,
  CloseAsMatchedInput,
  ConfirmItemFieldsInput,
  ConfirmOnboardingInput,
  ConfirmOnboardingResult,
  CreateItemInput,
  Ctx,
  DraftImageBatchFilter,
  DraftPick,
  InternalItemOnboardingActorInterface,
  ItemDetailSuggestions,
  ItemLabelReading,
  ItemOnboardingActorInterface,
  ItemOnboardingDto,
  ItemRef,
  ItemType,
  OnboardingStatus,
  OpenBatchDraftInput,
  OpenDraftInput,
  OpenImportDraftInput,
  PatchDraftInput,
  ReadTarget,
  ReopenDraftInput,
  ReprocessResult,
  RereadLabelInput,
  ReturnToCellarInput,
  SaveDraftFields,
  SaveDraftInput,
  StartOnboardingInput,
  SuggestItemDetailsInput,
  SuggestNewItemDetailsInput,
  TakenBackDraft,
  UnpatchDraftInput,
  VintageAnswer,
} from "@cellar-assistant/contracts";
import {
  actorMethodTimeout,
  BarcodeActorDescriptor,
  BrandRegistryActorDescriptor,
  barcodeActorId,
  CATALOG_CANDIDATES_KEY,
  CHOSEN_ITEM_TYPE_KEY,
  CLOSED_ONBOARDING_STATUSES,
  CONFIRMED_FIELDS_MAX,
  ConflictError,
  DRAFT_IMAGE_BATCH_MAX_IDS,
  DUPLICATE_CHECKED_KEY,
  DUPLICATE_SURE,
  draftBatchIds,
  draftBottleId,
  draftImageBatchActorId,
  EARLIEST_DRANK_AT,
  FINISHES_UNDONE_KEY,
  ForbiddenError,
  finishesUndoneOf,
  ITEM_ATTRIBUTE_KEY,
  ITEM_TYPE_SPECS,
  ITEM_TYPES,
  ItemOnboardingActorDescriptor,
  isActorError,
  isItemType,
  isKindUnknown,
  isOnboardingSource,
  isOnboardingStatus,
  isVintageAnswer,
  itemActorId,
  itemAttributeKeys,
  itemAttributeSpec,
  MAX_DRANK_AT_SKEW_MS,
  NotFoundError,
  normalizeBrandName,
  ONBOARDING_CANDIDATES_MAX,
  ONBOARDING_QUANTITY_MAX,
  type OnboardingCandidateDto,
  REFUSED_ITEMS_KEY,
  type ReferenceKind,
  requireItemAttributes,
  storedCandidatesOf,
  toFinishReasonOf,
  UNKNOWN_KIND_KEY,
  userCtx,
  ValidationError,
} from "@cellar-assistant/contracts";
import {
  DRAFT_KINDS,
  draftNeedOf,
} from "@cellar-assistant/contracts/draft-needs";
import {
  batchEntries,
  cellarItems,
  files,
  itemOnboardings,
  jobs,
} from "@cellar-assistant/db";
import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  notInArray,
  sql,
} from "@cellar-assistant/db/orm";
import { isOwner } from "@cellar-assistant/policy";
import type { ActorId, DaprClient } from "@dapr/dapr";
import { absentRow, EntityActorBase } from "../lib/actor-base.ts";
import { aiDecisionTimeoutMs } from "../lib/ai/config.ts";
import type {
  DecisionAnswer,
  DecisionQuestion,
  MeteredDecider,
} from "../lib/ai/decider-types.ts";
import { GEMINI_IMAGE_MIMES, requireImageMime } from "../lib/ai/image-mime.ts";
import { daprImageLoader, type ImageLoader } from "../lib/ai/images.ts";
import {
  type LookAlikeRow,
  lookAlikeRows,
  normalisedName,
  sameVintage,
  VINTAGE_READ_KEY,
  vintageOf,
} from "../lib/catalog-look-alikes.ts";
import {
  matchImportRows,
  type ParsedBatchRow,
  parseBatchRow,
} from "../lib/cellar-import.ts";
import type { DbOrTx } from "../lib/db.ts";
import { actorDb } from "../lib/db.ts";
import { getDuplicateDecider } from "../lib/decisions.ts";
import { derivedUuid } from "../lib/derived-uuid.ts";
import {
  daprVerifyFile,
  requireVerifiedFile,
  type VerifyFile,
} from "../lib/file-verification.ts";
import {
  requireBatchRunner,
  requireSignedIn,
  requireSystem,
} from "../lib/guards.ts";
import { internal } from "../lib/internal-client.ts";
import { ARCS } from "../lib/item-arcs.ts";
import { ITEM_TABLES } from "../lib/item-bindings.ts";
import type {
  ItemDefaultsProvider,
  ItemDefaultsRequest,
} from "../lib/item-defaults.ts";
import { itemDefaultsProvider } from "../lib/item-defaults.ts";
import type { ItemSuggestionsProvider } from "../lib/item-suggestions.ts";
import {
  emptySuggestibleFields,
  itemSuggestionsProvider,
} from "../lib/item-suggestions.ts";
import { enqueueOutbox } from "../lib/outbox.ts";
import { OUTBOX_TARGETS } from "../lib/outbox-targets.ts";
import { selectReferenceRows } from "../lib/reference-rows.ts";
import {
  filesS3Config,
  presignedStableGetUrl,
  readUrlWindowSettings,
  type StableReadWindow,
  stableReadWindow,
} from "../lib/s3-presign.ts";
import { placeIsVisible } from "../lib/unshared-places.ts";
import { isUuid, requireUuid } from "../lib/uuid.ts";
import { isCellarOwner, loadCellarAccess } from "../lib/visibility.ts";
import { catalogDrinksOf } from "./drafts-collection-actor.ts";
import { requireItemLimits } from "./item-actor.ts";

type OnboardingRow = typeof itemOnboardings.$inferSelect;

export type ItemOnboardingAggregate = { readonly row: OnboardingRow };

/* -------------------------------------------------------------------------- */
/* Injected seams (§8.5's synchronous allow-list)                              */
/* -------------------------------------------------------------------------- */

export type BarcodeEnsurer = (
  ctx: Ctx,
  code: string,
  type: string | null,
) => Promise<{ readonly code: string }>;

export type BrandResolver = (
  ctx: Ctx,
  name: string,
) => Promise<{ readonly id: string }>;

/**
 * H-133 (F-71): signs a browser GET URL for one stored object. Production
 * signs in process, exactly as `FileActor.presignRead` does
 * (`presignGetPublic` dials nothing); a test passes a fake.
 */
export type ImageSigner = (
  key: string,
  window: StableReadWindow,
) => Promise<string>;

const signImageInProcess: ImageSigner = (key, window) =>
  presignedStableGetUrl(filesS3Config(), key, window);

/**
 * `BarcodeActor(barcodeActorId(code, type))` — the canonical key, with the
 * scan's symbology as the hint that tells an 8-digit UPC-E from an EAN-8.
 * `confirm` already passes the canonical code; canonicalising again is free
 * (it is idempotent) and keeps this seam safe for any other caller.
 */
export const daprEnsureBarcode: BarcodeEnsurer = (ctx, code, type) =>
  internal(ctx)(BarcodeActorDescriptor, barcodeActorId(code, type)).ensure({
    type,
  });

/**
 * `BrandRegistryActor` is keyed by `normalizeBrandName(name)` — B3's note for
 * B2 is explicit that the key is built with that function and not by
 * lowercasing here, so `" Château Margaux "` and `"château margaux"` reach one
 * activation and produce one brand.
 */
export const daprResolveBrand: BrandResolver = (ctx, name) =>
  internal(ctx)(BrandRegistryActorDescriptor, normalizeBrandName(name)).resolve(
    name,
  );

/* -------------------------------------------------------------------------- */
/* Helpers                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * X19: the longest name, brand or detail `suggestDetails` puts in its prompt.
 * A product name is a few words; this only stops a client from padding a
 * metered model call.
 */
const MAX_SUGGEST_CONTEXT_CHARS = 200;

const iso = (value: Date | null): string =>
  (value ?? new Date(0)).toISOString();

/**
 * F-79 (WALK-A-R2-1): why a label read failed, kept on the `FAILED` row's
 * `read_failure` (F-84, FR-12) so To finish can say it
 * (`ItemOnboarding.readFailure`).
 * `PHOTO` is what the camera calls nothing-read or rejected ("Too blurry to
 * read"): the photo held nothing to read, or could not be used. `READER` is
 * every other failure, the reader's own (unreachable, timed out, refused):
 * "Couldn't read the label", since a sharper photo would not help.
 */
export type ReadFailure = "PHOTO" | "READER";
export const readFailureOf = (error: unknown): ReadFailure =>
  isActorError(error) &&
  (error.reason === "NOTHING_READ" ||
    (error.code === "VALIDATION" && error.reason === null))
    ? "PHOTO"
    : "READER";

const jsonOrNull = (value: unknown): string | null =>
  value === null || value === undefined ? null : JSON.stringify(value);

const statusOf = (value: string): OnboardingStatus =>
  isOnboardingStatus(value) ? value : "START";

const vintageAnswerOf = (value: string): VintageAnswer =>
  isVintageAnswer(value) ? value : "UNANSWERED";

/* -------------------------------------------------------------------------- */
/* SV-B · saved drafts                                                         */
/* -------------------------------------------------------------------------- */

/** A draft's text fields: a name or a brand, never an essay. */
const DRAFT_TEXT_MAX = 500;
/** `draft_fields` as JSON. A draft is a form's worth of values. */
const DRAFT_JSON_MAX = 16_384;
const CONFIRMED_FIELD_MAX_CHARS = 64;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const draftText = (value: unknown, field: string): string | null => {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    throw new ValidationError(`fields.${field} must be a string`);
  }
  const text = value.trim();
  if (text.length > DRAFT_TEXT_MAX) {
    throw new ValidationError(
      `fields.${field} must be at most ${DRAFT_TEXT_MAX} characters`,
    );
  }
  return text === "" ? null : text;
};

/** The shape checks `saveDraft` makes; everything else is the form's. */
export const draftFieldsOf = (value: unknown): SaveDraftFields => {
  if (!isPlainObject(value)) {
    throw new ValidationError("fields must be an object");
  }
  const attributes = value.attributes;
  if (
    attributes !== undefined &&
    attributes !== null &&
    !isPlainObject(attributes)
  ) {
    throw new ValidationError("fields.attributes must be an object");
  }
  const fields: SaveDraftFields = {
    name: draftText(value.name, "name"),
    description: draftText(value.description, "description"),
    country: draftText(value.country, "country"),
    brandName: draftText(value.brandName, "brandName"),
    attributes: attributes ?? null,
  };
  if (JSON.stringify(fields).length > DRAFT_JSON_MAX) {
    throw new ValidationError(
      `fields must be at most ${DRAFT_JSON_MAX} characters as JSON`,
    );
  }
  return fields;
};

/** Trimmed, de-duplicated, in the order given; bounded in count and length. */
/** F-6: `start`'s `routedItemType`, an item type or `null`. */
const routedItemTypeOf = (value: unknown): ItemType | null => {
  if (value === null) return null;
  if (typeof value === "string" && isItemType(value)) return value;
  throw new ValidationError(
    // eslint-disable-next-line @typescript-eslint/no-base-to-string -- error text only: any value is refused here, and an object naming itself "[object Object]" still names the field at fault
    `routedItemType "${String(value)}" is not an item type`,
  );
};

export const confirmedFieldsOf = (value: unknown): string[] => {
  if (!Array.isArray(value)) {
    throw new ValidationError("confirmedFields must be a list of field names");
  }
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") {
      throw new ValidationError("confirmedFields must be a list of strings");
    }
    const name = entry.trim();
    if (name === "" || out.includes(name)) continue;
    if (name.length > CONFIRMED_FIELD_MAX_CHARS) {
      throw new ValidationError(
        `a confirmed field name is at most ${CONFIRMED_FIELD_MAX_CHARS} characters`,
      );
    }
    out.push(name);
  }
  if (out.length > CONFIRMED_FIELDS_MAX) {
    throw new ValidationError(
      `at most ${CONFIRMED_FIELDS_MAX} confirmed fields`,
    );
  }
  return out;
};

/**
 * F-77: the label read's `labelItemType`, from the completion it stored in
 * `raw_defaults` — the seam keeps the whole answer there, grounding fields
 * included, so this is the detected kind's one record and needs no column of
 * its own. Anything that is not one of the six kinds (`NONE`, an older row's
 * completion that never asked, text that is not JSON) is `null`.
 */
const detectedItemTypeOf = (raw: string | null): ItemType | null => {
  if (raw === null) return null;
  // A completion may arrive fenced (```json … ```); the object is the answer.
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end < start) return null;
  let answer: unknown;
  try {
    answer = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  const value =
    typeof answer === "object" && answer !== null
      ? (answer as { labelItemType?: unknown }).labelItemType
      : undefined;
  return typeof value === "string" && isItemType(value) ? value : null;
};

/**
 * A bare year in a date column as that year's first day, how every form
 * stores one. An imported draft kept `"2019"` before CAPTURE-1, and Postgres
 * refuses that as a date after `confirm` has answered.
 */
const datedAttributes = (
  type: ItemType,
  attributes: Readonly<Record<string, unknown>>,
): Record<string, unknown> => {
  const vintage = attributes.vintage;
  return itemAttributeSpec(type, "vintage")?.kind === "date" &&
    /^\d{4}$/.test(String(vintage))
    ? { ...attributes, vintage: `${String(vintage)}-01-01` }
    : { ...attributes };
};

/** An emptied box is no answer: `""` is no word a column would take. */
const answered = (
  attributes: Readonly<Record<string, unknown>>,
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(attributes).filter(([, value]) => value !== ""),
  );

/**
 * Whether an item of `type` can hold `value` as its `key`. Its row is written
 * in delivery, where Postgres refuses a word that isn't in the kind's own list
 * after `confirm` has said it was added (R-191).
 */
export const attributeFits = async (
  db: DbOrTx,
  type: ItemType,
  key: string,
  value: unknown,
): Promise<boolean> => {
  const spec = itemAttributeSpec(type, key);
  if (spec === undefined) return false;
  if (value === null || value === undefined) return true;
  if (spec.kind === "boolean") return typeof value === "boolean";
  if (typeof value !== "string" && typeof value !== "number") return false;
  const { vocabulary } = spec;
  if (vocabulary === null) return true;
  return vocabulary.kind === "static"
    ? vocabulary.values.includes(String(value))
    : inReference(db, vocabulary.reference, value);
};

const inReference = async (
  db: DbOrTx,
  kind: ReferenceKind,
  value: unknown,
): Promise<boolean> =>
  (await selectReferenceRows(db, kind)).some((row) => row.value === value);

/** Refuses, before anything is queued, what the item's row can't hold. */
const requireItemFits = async (
  db: DbOrTx,
  type: ItemType,
  country: string | null,
  attributes: Readonly<Record<string, unknown>>,
): Promise<void> => {
  if (country !== null && !(await inReference(db, "country", country))) {
    throw new ValidationError("country is not one in the list");
  }
  for (const key of itemAttributeKeys(type)) {
    if (!(await attributeFits(db, type, key, attributes[key]))) {
      throw new ValidationError(
        `${key} is not one a ${type.toLowerCase()} can have`,
      );
    }
  }
};

/**
 * R-191: the attributes that go along when a draft becomes another kind: the
 * ones that kind has, with a value it accepts.
 */
const attributesAs = async (
  db: DbOrTx,
  type: ItemType,
  attributes: Readonly<Record<string, unknown>>,
): Promise<Record<string, unknown>> => {
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(
    answered(datedAttributes(type, attributes)),
  )) {
    try {
      requireItemLimits(type, { attributes: { [key]: value } });
    } catch (error) {
      if (error instanceof ValidationError) continue;
      throw error;
    }
    if (await attributeFits(db, type, key, value)) kept[key] = value;
  }
  return kept;
};

/* -------------------------------------------------------------------------- */
/* MC-whichone (H-44): the catalogue items a read looks like                   */
/* -------------------------------------------------------------------------- */

/**
 * How far below the best match a candidate may score and still be offered.
 * Without it a read of "Duvel" that names one item exactly would also offer
 * every name that merely contains the word.
 */
export const CANDIDATE_SPREAD = 0.25;

// Moved to `lib/catalog-look-alikes.ts` (J-44 shares them); kept importable here.
export {
  CANDIDATE_WORD_THRESHOLD,
  sameVintage,
} from "../lib/catalog-look-alikes.ts";

/**
 * Which of the scored rows to keep, best first: a name the read gave exactly
 * (case and spacing aside) that only one item has is that item alone — the
 * sure path (RA-2) — and otherwise every row within {@link CANDIDATE_SPREAD}
 * of the best, at most {@link ONBOARDING_CANDIDATES_MAX}.
 */
export const pickCandidates = (
  readName: string,
  rows: readonly LookAlikeRow[],
): OnboardingCandidateDto[] => {
  const ranked = [...rows]
    .filter((row) => isItemType(row.item_type))
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.name.localeCompare(b.name) ||
        a.item_id.localeCompare(b.item_id),
    );
  const toDto = (row: LookAlikeRow): OnboardingCandidateDto => ({
    item: { type: row.item_type as ItemType, id: row.item_id },
    confidence: Math.min(1, Math.max(0, row.score)),
  });
  const wanted = normalisedName(readName);
  const exact = ranked.filter((row) => normalisedName(row.name) === wanted);
  const [only] = exact;
  if (exact.length === 1 && only !== undefined) return [toDto(only)];
  const best = ranked[0]?.score ?? 0;
  return ranked
    .filter((row) => row.score >= best - CANDIDATE_SPREAD)
    .slice(0, ONBOARDING_CANDIDATES_MAX)
    .map(toDto);
};

/**
 * The look-alikes of a read's name among the catalogue's items of `types`.
 * A direct read of the item tables, which this actor does not own: reading is
 * not writing (§1.1), the precedent is `#requireItemNotAnotherUsers`, and an
 * `ItemSearchActor` call would be an entity → collection edge §8.5 does not
 * allow. Items carry no privacy column, so every signed-in viewer may see
 * each one. Runs in the caller's transaction, since the threshold is set for
 * that transaction only.
 */
const lookAlikes = async (
  tx: DbOrTx,
  read: Record<string, unknown>,
  readName: string,
  types: readonly ItemType[],
): Promise<FoundCandidates> => {
  const name = readName.trim();
  const rows = await lookAlikeRows(
    tx,
    name,
    types,
    ONBOARDING_CANDIDATES_MAX * 8,
  );
  const kept = rows.filter(
    (row) =>
      isItemType(row.item_type) &&
      sameVintage(row.item_type, read, row.vintage),
  );
  return {
    candidates: pickCandidates(name, kept),
    details: new Map(kept.map((row) => [row.item_id, row])),
  };
};

/** A lookup's candidates, best first, and each one's row for the duplicate check. */
type FoundCandidates = {
  readonly candidates: readonly OnboardingCandidateDto[];
  readonly details: ReadonlyMap<string, LookAlikeRow>;
};

/**
 * A read's look-alikes. Searched in the kind the read named, or the kind the
 * session was started as when the seam did not say; a read that named no
 * kind is searched in all six. `null` for a read with no name: no lookup at
 * all. Runs in its own transaction (the threshold is transaction-local), so
 * the duplicate check after it holds none open.
 */
const findCandidates = async (
  tx: DbOrTx,
  defaults: Record<string, unknown>,
  detected: ItemType | null | undefined,
  sessionType: ItemType,
): Promise<FoundCandidates | null> => {
  const name = defaults.name;
  if (typeof name !== "string" || name.trim().length === 0) return null;
  const types =
    detected === undefined
      ? [sessionType]
      : detected === null
        ? ITEM_TYPES
        : [detected];
  return lookAlikes(tx, defaults, name, types);
};

/**
 * A read's `defaults` with the duplicate check's outcome stored beside it: the
 * candidates under {@link CATALOG_CANDIDATES_KEY}, and under
 * {@link DUPLICATE_CHECKED_KEY} whether the decider answered for this read
 * (FR-2) — `false` on a degrade, with no photo, or with no decider.
 */
const withCandidates = (
  defaults: Record<string, unknown>,
  { candidates, checked }: Reranked,
): Record<string, unknown> => ({
  ...defaults,
  [DUPLICATE_CHECKED_KEY]: checked,
  [CATALOG_CANDIDATES_KEY]: candidates.map((candidate) => ({
    type: candidate.item.type,
    id: candidate.item.id,
    confidence: candidate.confidence,
  })),
});

/* -------------------------------------------------------------------------- */
/* The duplicate check (decisions G · dupbe, P8)                               */
/* -------------------------------------------------------------------------- */

/** At or above this, `NONE` clears the candidates and one candidate is the sure path. */
export { DUPLICATE_SURE };

/** What `#rerank` left: the candidates, and whether the decider answered (FR-2). */
type Reranked = {
  readonly candidates: readonly OnboardingCandidateDto[];
  readonly checked: boolean;
};

/** The `choice` option meaning "none of these is the bottle". */
export const DUPLICATE_NONE = "NONE";

/** The P8 probe's instructions (`eval/models/p8-duplicate.ts`), its none-word renamed. */
const DUPLICATE_INSTRUCTIONS =
  "The photo is of a product someone is adding to their catalogue. Which of " +
  "these existing catalogue items is exactly the product in the photo? The " +
  "same producer and the same product; when the label shows a vintage or age, " +
  "the same one. A different vintage, expression or variety of the same " +
  "producer is not the same product. Answer NONE when no item is.";

const describeCandidate = (
  candidate: OnboardingCandidateDto,
  row: LookAlikeRow | undefined,
): string =>
  [
    row?.name ?? candidate.item.id,
    row?.brand ? `brand ${row.brand}` : null,
    row?.vintage ? `vintage ${vintageOf(row.vintage) ?? row.vintage}` : null,
    row?.style ? `style ${row.style}` : null,
    candidate.item.type.toLowerCase(),
  ]
    .filter((part): part is string => part !== null)
    .join("; ");

/**
 * The one question: a `choice` over the candidates' item ids plus
 * {@link DUPLICATE_NONE}, each option the candidate as text.
 */
export const duplicateQuestions = (
  found: FoundCandidates,
): Readonly<Record<string, DecisionQuestion>> => ({
  same: {
    type: "choice",
    instructions: DUPLICATE_INSTRUCTIONS,
    options: {
      ...Object.fromEntries(
        found.candidates.map((candidate) => [
          candidate.item.id,
          describeCandidate(candidate, found.details.get(candidate.item.id)),
        ]),
      ),
      [DUPLICATE_NONE]: "None of these items is the product in the photo.",
    },
  },
});

/** The read's own fields as text: what the label said, beside the photo. */
export const readAsText = (
  defaults: Record<string, unknown>,
  brandName: string | null | undefined,
): string => {
  const lines = Object.entries(defaults)
    .filter(
      ([key, value]) =>
        key !== "fieldConfidence" &&
        key !== CATALOG_CANDIDATES_KEY &&
        key !== CHOSEN_ITEM_TYPE_KEY &&
        key !== DUPLICATE_CHECKED_KEY &&
        (typeof value === "string" || typeof value === "number") &&
        String(value).trim() !== "",
    )
    .map(([key, value]) => `${key}: ${String(value)}`);
  if (typeof brandName === "string" && brandName.trim() !== "") {
    lines.push(`brand: ${brandName}`);
  }
  return `What the label was read as:\n${lines.join("\n")}`;
};

/**
 * The decider's answer applied to the name-closeness candidates. Each
 * candidate's confidence becomes its probability of being the same item, and
 * they are ordered by it. `NONE` at p >= {@link DUPLICATE_SURE} clears them;
 * one candidate at p >= {@link DUPLICATE_SURE} is the sure path (RA-2's
 * one-entry state) — an offer, "Is this X?", never a merge (L6). An answer
 * that is not a choice leaves the candidates as they were.
 */
export const rerankCandidates = (
  candidates: readonly OnboardingCandidateDto[],
  answer: DecisionAnswer | undefined,
): OnboardingCandidateDto[] => {
  if (answer?.type !== "choice") return [...candidates];
  const p = (id: string): number => {
    const value = answer.probabilities[id];
    return typeof value === "number" && Number.isFinite(value)
      ? Math.min(1, Math.max(0, value))
      : 0;
  };
  if (p(DUPLICATE_NONE) >= DUPLICATE_SURE) return [];
  const ranked = candidates
    .map((candidate, index) => ({
      candidate: { ...candidate, confidence: p(candidate.item.id) },
      index,
    }))
    .sort(
      (a, b) =>
        b.candidate.confidence - a.candidate.confidence || a.index - b.index,
    )
    .map(({ candidate }) => candidate);
  const sure = ranked.filter((c) => c.confidence >= DUPLICATE_SURE);
  return sure.length === 1 ? sure : ranked;
};

/** F-36: what a label read leaves of its method's timeout for the reply. */
const READ_DEADLINE_MARGIN_MS = 5_000;

/** The label-reading methods a person waits on (§8.5). */
export type LabelReadMethod = "start" | "rereadLabel";

/**
 * F-36: how long a label read may take inside `method`, so the person never
 * gets a timeout for a read that goes on to complete. `start` also runs the
 * duplicate check after the read (one decider call, bounded by
 * `aiDecisionTimeoutMs`), so its read gets that much less. The read's own
 * chain — the type question, then the generative read beside the closed
 * fields — can outlast the method's timeout (CODE-2); past this deadline it
 * is abandoned and the session marked `FAILED`, which is what the person
 * is told.
 */
export const labelReadDeadlineMs = (method: LabelReadMethod): number =>
  actorMethodTimeout(ItemOnboardingActorDescriptor, method) -
  (method === "start" ? aiDecisionTimeoutMs() : 0) -
  READ_DEADLINE_MARGIN_MS;

/** `work`, or a rejection once `ms` pass; a late settle of `work` is dropped. */
const withinDeadline = async <T>(
  work: Promise<T>,
  ms: number,
  what: string,
): Promise<T> => {
  // Abandoned, not cancelled: a late rejection must not go unhandled.
  work.catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${what} took longer than ${ms} ms`)),
          ms,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

/** The id `confirm` gives the item it makes, after `undone` undone finishes. */
const finishItemId = (onboardingId: string, undone: number): string =>
  derivedUuid(onboardingId, undone === 0 ? "item" : `item:${undone}`);

/**
 * R-111 (VF-12): what a draft nobody has saved yet is shown as: the name and
 * maker its read gave. Once saved, the draft's own words stand, blank or not.
 */
const readWords = (row: OnboardingRow, key: string): string | null => {
  if (row.draftFields !== null || !isPlainObject(row.defaults)) return null;
  const value = row.defaults[key];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
};

/** A read nobody saved, as the fields of a draft. */
const unsavedFields = (row: OnboardingRow) => ({
  name: readWords(row, "name"),
  description: readWords(row, "description"),
  country: readWords(row, "country"),
  brandName: readWords(row, "brandName"),
  attributes: isPlainObject(row.defaults) ? row.defaults : {},
});

/** LB36: a save that names its draft and nothing else. */
const isBareSave = (input: SaveDraftInput): boolean =>
  Object.values(input).every((part) => part == null) &&
  input.cellarId === undefined &&
  input.placeId === undefined &&
  input.photoTakenAt === undefined;

/**
 * R-95, R-97: what a finish was given, as `saveDraft` stores it, so Undo
 * (`reopenDraft`) puts back everything the person chose, not what the draft
 * held before they chose it. A cellar is kept only when the finish names one:
 * the form files its bottle itself and passes `null`.
 */
const finishedAs = (
  itemType: ItemType,
  row: OnboardingRow,
  input: ConfirmOnboardingInput,
  name: string,
  cellarId: string | null,
) => {
  const words = (value: string | null | undefined): string | null =>
    value?.trim() ? value.trim() : null;
  const stored = isPlainObject(row.draftFields) ? row.draftFields : {};
  const attributes = input.attributes ?? stored.attributes ?? null;
  const vintage =
    itemType === "WINE" && isPlainObject(input.attributes)
      ? input.attributes.vintage
      : undefined;
  const brandName = words(input.brandName);
  return {
    draftFields: {
      name,
      description: words(input.description),
      country: words(input.country),
      brandName,
      attributes,
    },
    displayName: name,
    displayMaker: brandName,
    ...(vintage === undefined
      ? {}
      : { vintageAnswer: vintage === null ? "NON_VINTAGE" : "VINTAGE" }),
    ...(cellarId === null ? {} : { cellarId }),
  };
};

export const onboardingRowToDto = (row: OnboardingRow): ItemOnboardingDto => ({
  id: row.id,
  userId: row.userId,
  status: statusOf(row.status),
  itemType: isItemType(row.itemType.toUpperCase())
    ? (row.itemType.toUpperCase() as ItemType)
    : "WINE",
  barcode: row.barcode,
  barcodeType: row.barcodeType,
  frontLabelImageId: row.frontLabelImageId,
  backLabelImageId: row.backLabelImageId,
  defaults: jsonOrNull(row.defaults),
  rawDefaults: row.rawDefaults,
  detectedItemType: detectedItemTypeOf(row.rawDefaults),
  aiModel: row.aiModel,
  confidence: row.confidence,
  lastReprocessResult: jsonOrNull(row.lastReprocessResult),
  readFailure:
    row.status === "FAILED" &&
    (row.readFailure === "PHOTO" || row.readFailure === "READER")
      ? row.readFailure
      : null,
  createdAt: iso(row.createdAt),
  updatedAt: iso(row.updatedAt),
  cellarId: row.cellarId,
  confirmedFields: row.confirmedFields,
  vintageAnswer: vintageAnswerOf(row.vintageAnswer),
  displayName: row.displayName ?? readWords(row, "name"),
  displayMaker: row.displayMaker ?? readWords(row, "brandName"),
  // R-111: a read the person never answered shows its label too.
  imageId: row.imageId ?? row.frontLabelImageId,
  draftFields: jsonOrNull(row.draftFields),
  reopenCount: row.reopenCount,
  source: isOnboardingSource(row.source) ? row.source : "capture",
  quantity: row.quantity,
  noCellar: row.cellarId === null && row.noCellar === true,
  placeId: row.placeId,
  photoTakenAt: row.photoTakenAt?.toISOString() ?? null,
});

/**
 * YA-1: what a new read of a draft leaves alone in `defaults`: the kind the
 * person chose, the finishes undone and, once the draft was answered or saved,
 * its look-alikes. An unanswered read's (`COMPLETED`) are the new read's own.
 */
const answersKept = ({
  defaults,
  status,
}: OnboardingRow): Record<string, unknown> => {
  if (!isPlainObject(defaults)) return {};
  const kept = [
    CHOSEN_ITEM_TYPE_KEY,
    FINISHES_UNDONE_KEY,
    ...(status === "COMPLETED"
      ? []
      : [CATALOG_CANDIDATES_KEY, DUPLICATE_CHECKED_KEY, REFUSED_ITEMS_KEY]),
  ];
  return Object.fromEntries(
    kept.filter((key) => key in defaults).map((key) => [key, defaults[key]]),
  );
};

/** Whether a label read left anything on this row. */
const hasRead = ({ defaults }: OnboardingRow): boolean =>
  isPlainObject(defaults) && Object.keys(defaults).length > 0;

/**
 * R-303 to R-305: a read that found nothing because the label is of another
 * kind (F-227), never saved. The label was read again as that kind in a
 * session of its own, so this one is nobody's draft.
 */
const isLeftByKind = (row: OnboardingRow): boolean => {
  if (row.status !== "COMPLETED" || hasRead(row)) return false;
  const detected = detectedItemTypeOf(row.rawDefaults);
  return detected !== null && detected !== row.itemType;
};

/** VH-11: `no_cellar` as a write leaves it: a named cellar clears it. */
const noCellarOf = (
  cellarId: string | null,
  asked: boolean | null | undefined,
): { noCellar?: boolean | null } => {
  if (cellarId !== null) return { noCellar: null };
  return asked === undefined || asked === null
    ? {}
    : { noCellar: asked ? true : null };
};

/** CAPTURE-13: a count as sent, or `null` when none was; anything else is refused. */
const quantityOf = (value: number | null | undefined): number | null => {
  if (value === undefined || value === null) return null;
  if (
    !Number.isInteger(value) ||
    value < 1 ||
    value > ONBOARDING_QUANTITY_MAX
  ) {
    throw new ValidationError(
      `quantity must be a whole number from 1 to ${ONBOARDING_QUANTITY_MAX}`,
    );
  }
  return value;
};

/* -------------------------------------------------------------------------- */
/* Batches (qa2 PR 2)                                                          */
/* -------------------------------------------------------------------------- */

/**
 * On every write a person makes to a draft themselves: it is no batch's any
 * more, so a batch's Undo leaves it. (`updated_at` is the trigger's anyway.)
 */
const byHand = () => ({ batchId: null, updatedAt: new Date() });

/** What `patchDraft` may change, as a `SET_DRAFTS` entry keeps it (D15). */
export const draftBeforeOf = (
  row: Pick<
    OnboardingRow,
    | "itemType"
    | "cellarId"
    | "noCellar"
    | "draftFields"
    | "confirmedFields"
    | "vintageAnswer"
    | "displayName"
    | "displayMaker"
    | "defaults"
  >,
) => ({
  itemType: row.itemType,
  cellarId: row.cellarId,
  noCellar: row.noCellar,
  draftFields: row.draftFields,
  confirmedFields: row.confirmedFields,
  vintageAnswer: row.vintageAnswer,
  displayName: row.displayName,
  displayMaker: row.displayMaker,
  defaults: row.defaults,
});
type DraftBefore = ReturnType<typeof draftBeforeOf> & {
  /** The batch that wrote it last, whose mark Undo gives back (R-341). */
  readonly batchId?: string | null;
};

/** An entry's `before` as {@link draftBeforeOf} wrote it. */
const storedBefore = (value: BatchJson): DraftBefore => {
  if (
    !isPlainObject(value) ||
    typeof value.itemType !== "string" ||
    typeof value.vintageAnswer !== "string" ||
    !Array.isArray(value.confirmedFields)
  ) {
    throw new ValidationError("before is not a draft's");
  }
  return value as DraftBefore;
};

/** A write's own `updated_at`, whole: a JS `Date` drops the microseconds. */
const STAMP = {
  stamp: sql<string>`${itemOnboardings.updatedAt}::text`,
} as const;

const refusedClaim = (code: BatchEntryCode): ClaimDraftResult => ({
  claimed: null,
  code,
});

/** Off To finish: finished, matched, or thrown away. */
export const isClosed = (row: OnboardingRow): boolean =>
  CLOSED_ONBOARDING_STATUSES.some((status) => status === row.status);

/** A draft whose finish filed something: `reopenDraft` takes that back. */
const isFiled = (row: OnboardingRow): boolean =>
  row.status === "CONFIRMED" || row.status === "MATCHED";

/** The drink these bottles are of, when any of them is there. */
const drinkIn = async (
  db: DbOrTx,
  bottleIds: readonly string[],
): Promise<ItemRef | null> => {
  if (bottleIds.length === 0) return null;
  const [filed] = await db
    .select()
    .from(cellarItems)
    .where(inArray(cellarItems.id, [...bottleIds]))
    .limit(1);
  return filed === undefined ? null : ARCS.cellarItems.refOf(filed);
};

/**
 * What a draft a batch finished was filed as: the drink its bottles are, or,
 * with none, the one of the catalog it was matched to or the one it made. For
 * a claim still to land, the one it makes.
 */
export const drinkOfDraft = async (
  db: DbOrTx,
  draftId: string,
  bottleIds: readonly string[],
): Promise<ItemRef> => {
  const [row] = await db
    .select()
    .from(itemOnboardings)
    .where(eq(itemOnboardings.id, draftId));
  if (row === undefined) throw new NotFoundError(`draft ${draftId} not found`);
  const dto = onboardingRowToDto(row);
  const filed =
    (await drinkIn(db, bottleIds)) ??
    (row.status === "MATCHED"
      ? (await catalogDrinksOf(db, [dto])).get(draftId)
      : null);
  return (
    filed ?? {
      type: dto.itemType,
      id: finishItemId(draftId, finishesUndoneOf(row.defaults)),
    }
  );
};

/**
 * Kept in `item_onboardings.defaults`: the drink this draft's finish gave its
 * code to. Undo takes the code off that one, and off none that had it before.
 */
const CODE_GIVEN_KEY = "codeGivenTo";

export const codeGivenTo = (defaults: unknown): string | null => {
  const id = (isPlainObject(defaults) ? defaults : {})[CODE_GIVEN_KEY];
  return typeof id === "string" ? id : null;
};

/**
 * R-582, kept beside it: the catalog drink a batch filed this draft onto. A
 * check-in puts no bottle in a cellar, so nothing else says which it was.
 */
const FILED_ONTO_KEY = "filedOnto";

const filedOnto = (defaults: unknown): string | null => {
  const id = (isPlainObject(defaults) ? defaults : {})[FILED_ONTO_KEY];
  return typeof id === "string" ? id : null;
};

const withMatch = (
  defaults: unknown,
  itemId: string,
  givesCode: boolean,
): Record<string, unknown> => ({
  ...withoutMatch(defaults),
  [FILED_ONTO_KEY]: itemId,
  ...(givesCode ? { [CODE_GIVEN_KEY]: itemId } : {}),
});

/** The defaults of a match undone: neither key, and `null` with none left. */
const withoutMatch = (defaults: unknown): Record<string, unknown> | null => {
  const {
    [CODE_GIVEN_KEY]: _code,
    [FILED_ONTO_KEY]: _filed,
    ...rest
  } = isPlainObject(defaults) ? defaults : {};
  return Object.keys(rest).length === 0 ? null : rest;
};

/** Who made a catalog drink, and the code it has. */
export const drinkCodeOf = async (db: DbOrTx, { type, id }: ItemRef) => {
  const table = ITEM_TABLES[type];
  const [row] = await db
    .select({ createdById: table.createdById, code: table.barcodeCode })
    .from(table)
    .where(eq(table.id, id));
  return row;
};

/** Whether the drink is the person's own and has no code yet. */
const takesCode = async (
  db: DbOrTx,
  item: ItemRef,
  userId: string,
): Promise<boolean> => {
  const drink = await drinkCodeOf(db, item);
  return drink?.createdById === userId && drink.code === null;
};

/**
 * An undone finish: the draft as it was finished, its derived ids moved on
 * (F-209), so finishing it again makes its drink and bottles anew.
 */
const unfiled = (row: OnboardingRow) => ({
  ...(row.status === "CONFIRMED"
    ? {
        defaults: {
          ...(isPlainObject(row.defaults) ? row.defaults : {}),
          [FINISHES_UNDONE_KEY]: finishesUndoneOf(row.defaults) + 1,
        },
      }
    : { defaults: withoutMatch(row.defaults) }),
  reopenCount: sql`${itemOnboardings.reopenCount} + 1`,
});

/* -------------------------------------------------------------------------- */
/* The actor                                                                   */
/* -------------------------------------------------------------------------- */

/** When a photo was taken: an instant that has been (D18), as `drankAt` is. */
const photoTimeOf = (value: string | null): Date | null => {
  if (value === null) return null;
  const at = new Date(String(value));
  if (Number.isNaN(at.getTime())) {
    throw new ValidationError("photoTakenAt must be an ISO-8601 instant");
  }
  if (
    at.getTime() > Date.now() + MAX_DRANK_AT_SKEW_MS ||
    at.getTime() < Date.parse(EARLIEST_DRANK_AT)
  ) {
    throw new ValidationError("photoTakenAt must be in the past");
  }
  return at;
};

type DraftAnswers = {
  readonly itemType: ItemType | null;
  readonly fields: SaveDraftFields;
  readonly confirmedFields: readonly string[];
  readonly vintageAnswer: VintageAnswer;
  /** What it says of the catalog's drinks the draft may be. */
  readonly match: MatchAnswer;
};

/**
 * LB42: only the person answers a match, so a save leaves it as it is.
 * `none` is their "Not this"; a drink is the one the page told them it is.
 * `dropped` is 1.12.0's save: no longer asked, and nothing refused (LB54).
 */
type MatchAnswer = "kept" | "none" | "dropped" | OnboardingCandidateDto["item"];

/**
 * It comes among a save's or a check-in's fields, which are JSON:
 * `noneOfThese` (R-468), or `match` with the drink's kind and id (R-510).
 * 1.12.0 says neither, and counts on its save dropping what was asked (LB18).
 */
const matchAnswerOf = (fields: unknown, stored: unknown): MatchAnswer => {
  const said = isPlainObject(fields) ? fields : {};
  if (said.noneOfThese === true) return "none";
  const [named] =
    storedCandidatesOf({
      [CATALOG_CANDIDATES_KEY]: [said.match],
    }) ?? [];
  if (named !== undefined) return named.item;
  return said.noneOfThese === false || storedCandidatesOf(stored) === null
    ? "kept"
    : "dropped";
};

/** A draft's stored lookup, as that answer leaves it. */
const lookupAs = (match: MatchAnswer, stored: unknown) => {
  if (match === "kept") return {};
  if (match === "dropped") return { [CATALOG_CANDIDATES_KEY]: [] };
  const before = isPlainObject(stored) ? stored[REFUSED_ITEMS_KEY] : undefined;
  const refused: unknown[] = Array.isArray(before) ? before : [];
  if (match === "none") {
    const asked = (storedCandidatesOf(stored) ?? []).map(({ item }) => item.id);
    return {
      [CATALOG_CANDIDATES_KEY]: [],
      [REFUSED_ITEMS_KEY]: [...new Set([...refused, ...asked])],
    };
  }
  return {
    [CATALOG_CANDIDATES_KEY]: [{ ...match, confidence: 1 }],
    [DUPLICATE_CHECKED_KEY]: true,
    [REFUSED_ITEMS_KEY]: refused.filter((id) => id !== match.id),
  };
};

/**
 * What the draft's form says, as the row's columns hold it. Another kind than
 * the row's takes only the attributes it has. "None of these" makes a stored
 * lookup `[]` (MC-whichone), and the row stops asking "Which one?"; whatever
 * else is saved leaves it (LB42). A chosen kind is kept beside the read (C-1,
 * FR-18).
 */
const answeredColumns = async (
  db: DbOrTx,
  row: OnboardingRow,
  { itemType, match, ...said }: DraftAnswers,
) => {
  let { fields, vintageAnswer } = said;
  let confirmedFields = [...said.confirmedFields];
  const had = fields.attributes;
  if (itemType !== null && itemType !== row.itemType && had != null) {
    const attributes = await attributesAs(db, itemType, had);
    fields = { ...fields, attributes };
    confirmedFields = confirmedFields.filter(
      (key) => !(key in had) || key in attributes,
    );
    if (vintageAnswer === "VINTAGE" && "vintage" in had) {
      vintageAnswer = "vintage" in attributes ? "VINTAGE" : "UNANSWERED";
    }
  }
  return {
    ...(match === "kept" && itemType === null
      ? {}
      : {
          defaults: {
            ...(isPlainObject(row.defaults) ? row.defaults : {}),
            ...lookupAs(match, row.defaults),
            ...(itemType === null ? {} : { [CHOSEN_ITEM_TYPE_KEY]: itemType }),
          },
        }),
    ...(itemType === null ? {} : { itemType }),
    confirmedFields,
    vintageAnswer,
    draftFields: fields,
    displayName: fields.name ?? null,
    displayMaker: fields.brandName ?? null,
  };
};

/**
 * `CHECK_IN_NEW` (D16): the draft as its form has it now, in no cellar, and
 * the columns that says something new about. A form sent is somebody standing
 * behind the name it holds, and it is there though the photo was never read.
 */
export const draftForCheckIn = async (
  db: DbOrTx,
  row: OnboardingRow,
  checkIn: NonNullable<ClaimDraftInput["checkIn"]>,
): Promise<{
  readonly row: OnboardingRow;
  readonly answers: Partial<OnboardingRow>;
}> => {
  const { itemType, vintageAnswer } = checkIn;
  if (itemType !== null && !isItemType(itemType)) {
    throw new ValidationError(`"${String(itemType)}" is not an item type`);
  }
  if (vintageAnswer !== null && !isVintageAnswer(vintageAnswer)) {
    throw new ValidationError(
      "vintageAnswer must be VINTAGE, NON_VINTAGE or UNANSWERED",
    );
  }
  const inNone = { ...row, cellarId: null, noCellar: true };
  if (checkIn.fields === null) {
    if (
      itemType !== null ||
      vintageAnswer !== null ||
      checkIn.confirmedFields !== null
    ) {
      throw new ValidationError(
        "itemType, confirmedFields and vintageAnswer go with fields",
      );
    }
    return { row: inNone, answers: {} };
  }
  const fields = draftFieldsOf(checkIn.fields);
  const dated = answered(fields.attributes ?? {}).vintage != null;
  const answers = await answeredColumns(db, row, {
    itemType,
    fields,
    confirmedFields: confirmedFieldsOf([
      ...(checkIn.confirmedFields ?? row.confirmedFields),
      "name",
    ]),
    vintageAnswer:
      vintageAnswer ?? (dated ? "VINTAGE" : vintageAnswerOf(row.vintageAnswer)),
    match: matchAnswerOf(checkIn.fields, row.defaults),
  });
  return {
    row: {
      ...inNone,
      ...answers,
      status: isClosed(row) ? row.status : "NEEDS_DETAILS",
    },
    answers,
  };
};

/** An import row's answers, as the draft made of it holds them. */
export const importedAnswers = (row: ParsedBatchRow) => {
  // The column can't be empty: `UNKNOWN_KIND_KEY` says nobody chose this.
  const itemType = row.itemType ?? "WINE";
  const yearKey = VINTAGE_READ_KEY[itemType];
  const dated = row.vintage !== null && yearKey !== null;
  const attributes = {
    ...(dated
      ? datedAttributes(itemType, { [yearKey]: String(row.vintage) })
      : {}),
    ...(row.itemType === null || row.style === null
      ? {}
      : { [DRAFT_KINDS[itemType].styleKey]: row.style }),
  };
  const vintageAnswer: VintageAnswer = dated
    ? "VINTAGE"
    : row.nonVintage && yearKey !== null
      ? "NON_VINTAGE"
      : "UNANSWERED";
  const fields = {
    name: row.name,
    description: null,
    country: null,
    brandName: row.maker,
    attributes: Object.keys(attributes).length === 0 ? null : attributes,
  } satisfies SaveDraftFields;
  return { itemType, fields, vintageAnswer };
};

export class ItemOnboardingActor
  extends EntityActorBase<ItemOnboardingAggregate>
  implements ItemOnboardingActorInterface, InternalItemOnboardingActorInterface
{
  static readonly category: ActorCategory =
    ItemOnboardingActorDescriptor.category;

  readonly #defaultsProvider: ItemDefaultsProvider;
  readonly #ensureBarcode: BarcodeEnsurer;
  readonly #resolveBrand: BrandResolver;
  readonly #verifyFile: VerifyFile;
  readonly #suggestionsProvider: ItemSuggestionsProvider;
  readonly #signImage: ImageSigner;
  readonly #duplicateDecider: () => MeteredDecider;
  readonly #loadImages: ImageLoader;
  readonly #readDeadlineMs: (method: LabelReadMethod) => number;
  /** F-65: what `start` holds back after the read for the duplicate check. */
  readonly #decisionBudgetMs: () => number;

  constructor(
    daprClient: DaprClient,
    id: ActorId,
    db: DbOrTx = actorDb(),
    defaultsProvider: ItemDefaultsProvider = itemDefaultsProvider(),
    ensureBarcode: BarcodeEnsurer = daprEnsureBarcode,
    resolveBrand: BrandResolver = daprResolveBrand,
    verifyFile: VerifyFile = daprVerifyFile,
    // Last, so every existing construction site keeps its meaning (X19).
    suggestionsProvider: ItemSuggestionsProvider = itemSuggestionsProvider(),
    // H-133: after it, for the same reason.
    signImage: ImageSigner = signImageInProcess,
    // dupbe: after it, for the same reason. A getter, so the decider
    // `installAI` sets after construction is the one asked.
    duplicateDecider: () => MeteredDecider = getDuplicateDecider,
    loadImages: ImageLoader = daprImageLoader,
    // F-36: last, for the same reason; a test shortens it.
    readDeadlineMs: (method: LabelReadMethod) => number = labelReadDeadlineMs,
    // F-65: after it, for the same reason; a test shortens it.
    decisionBudgetMs: () => number = aiDecisionTimeoutMs,
  ) {
    super(daprClient, id, db);
    this.#readDeadlineMs = readDeadlineMs;
    this.#decisionBudgetMs = decisionBudgetMs;
    this.#defaultsProvider = defaultsProvider;
    this.#ensureBarcode = ensureBarcode;
    this.#resolveBrand = resolveBrand;
    this.#verifyFile = verifyFile;
    this.#suggestionsProvider = suggestionsProvider;
    this.#signImage = signImage;
    this.#duplicateDecider = duplicateDecider;
    this.#loadImages = loadImages;
  }

  /**
   * The duplicate check: one `duplicate_decision` call reranking the
   * name-closeness candidates ({@link rerankCandidates}). Asked only with
   * at least one candidate and a front-label photo, the evidence P8 measured.
   *
   * L5's one exception: a failure degrades instead of failing the read,
   * because the candidates are an offer and the read is the operation. An
   * unconfigured decider (no key) keeps name-closeness silently; any other
   * failure keeps it with an error log line. Either way `checked` is false,
   * so the client never reads name closeness as "same item" (FR-2).
   *
   * F-65: the image load and the decider (whose retries can run to about
   * 46 s) are bounded by `budgetMs`, what the calling method has left; past
   * it the check is abandoned like any other failure.
   */
  async #rerank(
    ctx: Ctx,
    frontLabelImageId: string | null,
    defaults: Record<string, unknown>,
    brandName: string | null | undefined,
    found: FoundCandidates,
    budgetMs: number,
  ): Promise<Reranked> {
    const kept: Reranked = { candidates: found.candidates, checked: false };
    if (found.candidates.length === 0 || frontLabelImageId === null) {
      return kept;
    }
    try {
      return await withinDeadline(
        this.#decide(ctx, frontLabelImageId, defaults, brandName, found),
        Math.max(0, budgetMs),
        "the duplicate check",
      );
    } catch (error) {
      if (isActorError(error) && error.reason === "AI_UNCONFIGURED") {
        return kept;
      }
      console.error(
        `ItemOnboardingActor(${this.key}): duplicate_decision failed; ` +
          "keeping the name-closeness candidates",
        error,
      );
      return kept;
    }
  }

  /** `#rerank`'s one decider call over the front label and the read. */
  async #decide(
    ctx: Ctx,
    frontLabelImageId: string,
    defaults: Record<string, unknown>,
    brandName: string | null | undefined,
    found: FoundCandidates,
  ): Promise<Reranked> {
    const [bytes] = await this.#loadImages(ctx, [frontLabelImageId]);
    if (bytes === undefined) {
      throw new Error(`no image loaded for file ${frontLabelImageId}`);
    }
    const response = await this.#duplicateDecider()(ctx).decide({
      input: [
        {
          kind: "image",
          bytes,
          mimeType: requireImageMime(
            bytes,
            GEMINI_IMAGE_MIMES,
            "duplicate check",
          ),
          resolution: "medium",
        },
        { kind: "text", text: readAsText(defaults, brandName) },
      ],
      questions: duplicateQuestions(found),
    });
    const same = response.answers.same;
    return {
      candidates: rerankCandidates(found.candidates, same),
      checked: same?.type === "choice",
    };
  }

  protected async loadAggregate(
    id: string,
  ): Promise<ItemOnboardingAggregate | null> {
    if (!isUuid(id)) return null;
    const [row] = await this.db
      .select()
      .from(itemOnboardings)
      .where(eq(itemOnboardings.id, id));
    return row === undefined ? null : { row };
  }

  /**
   * §2.1: "Visibility: owner only." Not friends, not the public.
   *
   * Refused as **absent**, not as forbidden (E5b). There is no third party who
   * may see an onboarding without owning it, so `ForbiddenError` here could
   * only ever mean "this id names a real row, and it is somebody else's" —
   * which is an existence oracle, and the only thing a stranger could learn
   * from this actor at all. `NotFoundError` with `requireAggregate()`'s own
   * wording makes the two cases one case; `CellarActor`'s `requireAllowed` is the
   * same decision where a visible-but-not-yours state does exist.
   */
  protected override canSee(
    ctx: Ctx,
    aggregate: ItemOnboardingAggregate,
  ): boolean {
    return isOwner(ctx, aggregate.row.userId);
  }

  /**
   * E5a — **the owner check for the cellar `confirm` is about to write into.**
   *
   * `canSee` above authorizes the *onboarding*. It says nothing about
   * `input.cellarId`, and `confirm` used to enqueue
   * `{targetActor:"CellarActor", targetId: cellarId, method:"addItem"}` on
   * nothing but the caller's word — so any signed-in user could file an item
   * into any other user's cellar, PRIVATE included, with
   * `cellar_items.created_by` set to themselves.
   *
   * ## Why the check has to be here and not in `CellarActor.addItem`
   *
   * `addItem` *does* call `#requireOwner`, and it is not a missing check —
   * it is a check that cannot fire on this path. The outbox delivers as
   * `systemCtx`, and every owner gate in this codebase opens with
   * `if (bypassesPolicy(ctx)) return;` because a system delivery has no viewer
   * to authorize. So the outbox is a **privilege boundary**: whatever the
   * authenticated caller can persuade an actor to enqueue is executed with
   * policy off. Anything the far end can no longer verify has to be verified
   * *before the row is written*.
   *
   * That is the same argument as A7c (1) at the `requireItemAttributes` call
   * below — a rejection raised during delivery is not a rejection the caller
   * ever sees — sharpened by one degree: there, delivery raised the error too
   * late; here, delivery does not raise it at all.
   *
   * ## Why a `select` and not `CellarActor.get`
   *
   * §8.5's synchronous allow-list for an entity actor is closed —
   * `FileActor`, `BudgetActor`, `EmbeddingActor`, `BrandRegistryActor`,
   * `BarcodeActor`, and other entity actors **only via the outbox**. An
   * `ItemOnboardingActor → CellarActor` call would be a new sixth edge, and
   * an outbox hop cannot answer a question `confirm` must answer *before* it
   * commits. So this reads the two rows directly, which adds no edge at all:
   * §1.1's table ownership governs **writes** (`packages/db/src/writers.ts`
   * still maps `cellars` and `cellar_owners` to `CellarActor`, and this method
   * writes neither). The precedent is `CellarActor.#friendshipsOf`, which
   * reads `friends` — a table it does not own — for exactly this kind of
   * authorization decision, and which `lib/visibility.ts` documents as
   * deliberate rather than accidental.
   *
   * ## Whose ownership, and why no `bypassesPolicy` escape
   *
   * The subject is `item_onboardings.user_id`, not `ctx.viewerId`: that is the
   * id `confirm` puts in `createdBy` on the payload, so it is the id whose
   * write access has to hold. Checking it rather than the viewer also means an
   * `admin` confirming on a user's behalf still cannot file the item somewhere
   * that user could not — and deliberately gives this method **no
   * `bypassesPolicy` branch**, because such a branch is precisely what turned
   * `addItem`'s gate into a no-op.
   *
   * `NotFoundError` for both "no such cellar" and "not yours", per
   * `CellarActor`'s own line that absence and denial are indistinguishable: a
   * caller who is neither creator nor co-owner learns nothing about which of
   * the two it was.
   */
  async #requireCellarWriteAccess(
    cellarId: string,
    ownerId: string,
  ): Promise<void> {
    const cellar = await loadCellarAccess(this.db, cellarId);
    if (cellar !== null && isCellarOwner(cellar, ownerId)) return;
    // `CellarActor`'s own absent answer, so this is the same bytes the cellar
    // would give for an id that names nothing.
    throw absentRow("CellarActor", cellarId);
  }

  /**
   * D18: where and when the label was photographed, of the two the input
   * names. A place its owner can't see is one that isn't there.
   */
  async #photoPlaceOf(
    input: Pick<SaveDraftInput, "placeId" | "photoTakenAt">,
    userId: string,
  ): Promise<{ placeId?: string | null; photoTakenAt?: Date | null }> {
    const placeId =
      input.placeId == null
        ? input.placeId
        : requireUuid(input.placeId, "placeId").toLowerCase();
    if (
      placeId != null &&
      !(await placeIsVisible(this.db, userCtx(userId, "draft"), placeId))
    ) {
      throw new NotFoundError(`place ${placeId} not found`);
    }
    return {
      ...(placeId === undefined ? {} : { placeId }),
      ...(input.photoTakenAt === undefined
        ? {}
        : { photoTakenAt: photoTimeOf(input.photoTakenAt) }),
    };
  }

  /**
   * E5a (second instance) — `input.itemId` is caller-supplied too.
   *
   * `itemId` is documented as a client-minted idempotency key, and for a fresh
   * uuid that is all it is. Point it at an item that *already exists* and it
   * becomes a target id: `ItemActor.create` short-circuits to a read (so
   * nothing is overwritten), and then the `linkBrand` row this method enqueues
   * next is delivered as `systemCtx` to somebody else's item — past
   * `ItemActor.linkBrand`'s `#requireCreator` gate, which the system ctx opens.
   * Net effect: any signed-in user could attach a brand of their choosing to
   * any item in the catalog, and set it primary.
   *
   * Strictly less severe than the cellar hole — `wines` and its five siblings
   * carry no privacy column, so this is integrity on shared catalog rows rather
   * than a write into private data — but it is the same mechanism and it is
   * closed the same way, and it is why the creator check reads the item table
   * directly (as `BarcodeActor.#itemCreator` does) instead of asking
   * `ItemActor`.
   *
   * A *new* id is not an error: `createdById === null` means no such row yet,
   * which is the ordinary case this parameter exists for.
   */
  async #requireItemNotAnotherUsers(
    item: ItemRef,
    ownerId: string,
  ): Promise<void> {
    // `ITEM_TABLES` is total over `ItemType`: a seventh type is covered here
    // the moment it is bound, rather than silently skipping the check.
    const table = ITEM_TABLES[item.type];
    const [row] = await this.db
      .select({ createdById: table.createdById })
      .from(table)
      .where(eq(table.id, item.id));
    if (row === undefined || row.createdById === ownerId) return;
    throw new ForbiddenError(
      `${item.type.toLowerCase()} ${item.id} belongs to another user`,
    );
  }

  async get(ctx: Ctx): Promise<ItemOnboardingDto> {
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    return {
      ...onboardingRowToDto(aggregate.row),
      itemId: await this.#itemMade(aggregate.row),
    };
  }

  /**
   * R-47: the item this session's finish made, read from the item itself
   * (`item_onboarding_id`). A finish undone leaves its item behind with the
   * same link, so the id `confirm` derives for this finish is looked for
   * first; a caller's own id is told apart only when nothing was undone.
   *
   * R-582: or the catalog drink a batch filed it onto, while that is there.
   */
  async #itemMade(row: OnboardingRow): Promise<string | null> {
    const table = ITEM_TABLES[onboardingRowToDto(row).itemType];
    if (row.status === "MATCHED") {
      const id = filedOnto(row.defaults);
      if (id === null) return null;
      const [known] = await this.db
        .select({ id: table.id })
        .from(table)
        .where(eq(table.id, id));
      return known?.id ?? null;
    }
    if (row.status !== "CONFIRMED") return null;
    const made = and(
      eq(table.itemOnboardingId, this.key),
      eq(table.createdById, row.userId),
    );
    const undone = finishesUndoneOf(row.defaults);
    const [derived] = await this.db
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.id, finishItemId(this.key, undone)), made));
    if (derived !== undefined) return derived.id;
    if (undone > 0) return null;
    const own = await this.db
      .select({ id: table.id })
      .from(table)
      .where(made)
      .limit(2);
    return own.length === 1 ? (own[0]?.id ?? null) : null;
  }

  /**
   * Create the onboarding row and run the extraction.
   *
   * **The one method in this codebase that deliberately awaits a model call in
   * a turn.** §8.5 sanctions it here and in `PlaceCreationActor` and nowhere
   * else, because the user is sitting in front of a spinner waiting for the
   * answer; the cost is bounded to this onboarding id.
   *
   * Idempotent on `this.key` (§8.4): a retry after a completed extraction
   * returns the stored defaults without calling the model again. A retry after
   * a *failed* one re-runs it, which is the point of retrying.
   *
   * Both label ids go through `requireVerifiedFile` first — see the comment at
   * the check for why, and §8.5 for why an entity actor may call `FileActor`.
   */
  async start(
    ctx: Ctx,
    input: StartOnboardingInput,
  ): Promise<ItemOnboardingDto> {
    requireUuid(this.key, "onboardingId");
    const userId = ctx.viewerId;
    if (userId === null) {
      throw new ForbiddenError("sign in to start an item onboarding");
    }
    if (!isItemType(input.itemType)) {
      throw new ValidationError(`"${input.itemType}" is not an item type`);
    }
    const existing = this.aggregate;
    if (existing !== null) {
      await this.requireVisible(ctx, existing);
      if (
        existing.row.status === "COMPLETED" &&
        existing.row.defaults !== null
      ) {
        return onboardingRowToDto(existing.row);
      }
      // A closed session (it created its item, or filed a catalogue match)
      // is answered as it stands, never re-read. X05's `?draft=<id>` resume
      // can call `start` again on a session the person already finished —
      // from history, or a late "Review" toast — and a re-run here would
      // spend a model call and then write `COMPLETED` (or `FAILED`) over
      // `CONFIRMED`, reopening the session `confirm` short-circuits on.
      // `closeAsMatched` and `reprocess` keep a closed status the same way.
      // SV-B: so is a saved "Needs details" draft — resuming it must not
      // spend a model call or write `COMPLETED` over the person's save.
      if (
        existing.row.status === "CONFIRMED" ||
        existing.row.status === "MATCHED" ||
        existing.row.status === "NEEDS_DETAILS" ||
        // H-133: nor may a resume bring a deleted draft back.
        existing.row.status === "DISCARDED"
      ) {
        return onboardingRowToDto(existing.row);
      }
    }

    // E2f: the fourth instance of "never trust the client's done" (§4). Both
    // label ids are caller-supplied `files.id`s, and until this check they were
    // written to the row *and* handed to the vision seam on nothing but the
    // caller's word — so a signed-in user could name another user's photo and
    // have the model read it back to them, and a `files` row minted by
    // `createUploadTarget` with no bytes behind it produced a doomed extraction.
    // Shape first, because a non-uuid used to reach Postgres and surface as a
    // 500 instead of a `ValidationError`.
    //
    // The check sits after the idempotency return, like `MenuScanActor.create`:
    // a retry of a completed onboarding costs no sidecar hop. It sits *before*
    // the insert and before the provider call, and outside the `existing ===
    // null` branch, because the retry-after-FAILED path skips the insert but
    // still feeds `input`'s ids to the model.
    const frontLabelImageId =
      input.frontLabelImageId == null
        ? null
        : requireUuid(input.frontLabelImageId, "frontLabelImageId");
    const backLabelImageId =
      input.backLabelImageId == null
        ? null
        : requireUuid(input.backLabelImageId, "backLabelImageId");
    if (frontLabelImageId !== null) {
      await requireVerifiedFile(
        this.#verifyFile,
        ctx,
        frontLabelImageId,
        "an item onboarding",
      );
    }
    if (backLabelImageId !== null) {
      await requireVerifiedFile(
        this.#verifyFile,
        ctx,
        backLabelImageId,
        "an item onboarding",
      );
    }

    // H-43: a caller-supplied cellar is checked before it is stored.
    const cellarId =
      input.cellarId == null
        ? null
        : requireUuid(input.cellarId, "cellarId").toLowerCase();
    if (cellarId !== null) {
      await this.#requireCellarWriteAccess(cellarId, userId);
    }

    // D18: only a new session takes them; a read tried again keeps its own.
    const taken =
      existing === null ? await this.#photoPlaceOf(input, userId) : {};

    const request: ItemDefaultsRequest = {
      itemType: input.itemType,
      frontLabelImageId,
      backLabelImageId,
      barcode: input.barcode ?? null,
      barcodeType: input.barcodeType ?? null,
      // F-6: only with a front label, the photo the router looked at.
      ...(input.routedItemType === undefined || frontLabelImageId === null
        ? {}
        : { routedItemType: routedItemTypeOf(input.routedItemType) }),
    };

    // YA-1: a back label belongs to the draft its front label is on.
    if (
      existing === null &&
      frontLabelImageId !== null &&
      backLabelImageId !== null
    ) {
      const draft = await this.#draftOfFront(
        userId,
        frontLabelImageId,
        input.itemType,
      );
      if (draft !== null) {
        return await this.#readIntoDraft(ctx, draft, request, backLabelImageId);
      }
    }

    if (existing === null) {
      await this.tx(async (tx) => {
        await tx
          .insert(itemOnboardings)
          .values({
            id: this.key,
            userId,
            cellarId,
            ...noCellarOf(cellarId, input.noCellar),
            ...taken,
            itemType: input.itemType,
            status: "START",
            barcode: input.barcode ?? null,
            barcodeType: input.barcodeType ?? null,
            frontLabelImageId,
            backLabelImageId,
          })
          .onConflictDoNothing({ target: itemOnboardings.id });
      });
      await this.reload();
    }

    // F-65: the read and the duplicate check share `start`'s one budget.
    const readStarted = Date.now();
    let result: Awaited<ReturnType<ItemDefaultsProvider>>;
    try {
      // Outside `this.tx`, deliberately: a 30-second model call must not hold
      // a Postgres transaction open for its duration. F-36: and inside the
      // method's timeout, so the person is never told a read failed that
      // then completes.
      result = await withinDeadline(
        this.#defaultsProvider(ctx, request),
        this.#readDeadlineMs("start"),
        "the label read",
      );
    } catch (error) {
      await this.tx(async (tx) => {
        await tx
          .update(itemOnboardings)
          .set({
            status: "FAILED",
            // F-79: the reason goes with the row (a retry overwrites it).
            // F-84 (FR-12): in its own column; `defaults` holds only what a
            // read produced, so a refused read writes none.
            readFailure: readFailureOf(error),
            // H-45: an unread photo is still the draft's picture.
            imageId: frontLabelImageId,
            updatedAt: new Date(),
          })
          .where(eq(itemOnboardings.id, this.key));
      });
      await this.reload();
      throw error;
    }

    const defaults = await this.#withLookAlikes(
      ctx,
      request,
      result,
      readStarted,
    );
    await this.tx(async (tx) => {
      await tx
        .update(itemOnboardings)
        .set({
          status: "COMPLETED",
          defaults,
          readFailure: null,
          rawDefaults: result.raw,
          aiModel: result.model,
          confidence: result.confidence,
          updatedAt: new Date(),
        })
        .where(eq(itemOnboardings.id, this.key));
    });
    await this.reload();
    return onboardingRowToDto(this.requireAggregate().row);
  }

  /**
   * MC-whichone (H-44): the catalogue's look-alikes, stored with the read,
   * reranked by the duplicate check outside any transaction.
   */
  async #withLookAlikes(
    ctx: Ctx,
    request: ItemDefaultsRequest,
    result: Awaited<ReturnType<ItemDefaultsProvider>>,
    readStarted: number,
  ): Promise<Record<string, unknown>> {
    const found = await this.tx((tx) =>
      findCandidates(
        tx,
        result.defaults,
        result.detectedItemType,
        request.itemType,
      ),
    );
    if (found === null) return result.defaults;
    return withCandidates(
      result.defaults,
      await this.#rerank(
        ctx,
        request.frontLabelImageId,
        result.defaults,
        result.brandName,
        found,
        readStarted +
          this.#readDeadlineMs("start") +
          this.#decisionBudgetMs() -
          Date.now(),
      ),
    );
  }

  /**
   * YA-1: the owner's draft this front label is on, whichever id the back
   * label was sent under. A session whose read failed, or found nothing
   * because the label is of another kind (R-303, the kind moved to a session
   * of its own), is no draft to add to: a new read replaces it (L26).
   *
   * A draft doubled before this rule has several rows. The one the person
   * sees comes first: open, then set aside, then of the kind asked for, then
   * with no back label yet.
   */
  async #draftOfFront(
    userId: string,
    frontLabelImageId: string,
    itemType: ItemType,
  ): Promise<OnboardingRow | null> {
    const rows = await this.db
      .select()
      .from(itemOnboardings)
      .where(
        and(
          eq(itemOnboardings.userId, userId),
          eq(itemOnboardings.frontLabelImageId, frontLabelImageId),
          notInArray(itemOnboardings.status, ["START", "FAILED"]),
        ),
      )
      .orderBy(
        sql`${itemOnboardings.status} in ('CONFIRMED', 'MATCHED', 'DISCARDED')`,
        sql`${itemOnboardings.status} <> 'NEEDS_DETAILS'`,
        sql`${itemOnboardings.itemType} <> ${itemType}`,
        sql`${itemOnboardings.backLabelImageId} is not null`,
        desc(itemOnboardings.updatedAt),
        desc(itemOnboardings.id),
      );
    return rows.find((row) => !isLeftByKind(row)) ?? null;
  }

  /**
   * YA-1: read a back label into the draft it was added to. This key stays
   * without a row, so at no moment do two drafts of the same bottles wait,
   * whatever the caller does next or never does. The answer is the draft
   * itself, id included. A failed read leaves it exactly as it was.
   *
   * The draft keeps what is the person's: its fields, count, cellar, kind,
   * an answered "Which one?" and its undone finishes. `updated_at` moves (a
   * trigger stamps every write), so the form that asked takes the answer's over
   * and still tells a save made elsewhere by it (R-306).
   *
   * The model call runs in this key's turn, so the draft can be added or
   * saved meanwhile. The write therefore touches only the read's own columns,
   * only while the draft is open, and the draft's own turns read the row
   * afresh (`onActorMethodPre`).
   */
  async #readIntoDraft(
    ctx: Ctx,
    draft: OnboardingRow,
    request: ItemDefaultsRequest,
    backLabelImageId: string,
  ): Promise<ItemOnboardingDto> {
    // Finished or deleted: answered as it stands, like `start` on its own id.
    // So is a repeat of a back label it was read with already, in that kind.
    if (
      CLOSED_ONBOARDING_STATUSES.some((status) => status === draft.status) ||
      (draft.backLabelImageId === backLabelImageId &&
        hasRead(draft) &&
        (request.itemType === draft.itemType ||
          request.itemType === detectedItemTypeOf(draft.rawDefaults)))
    ) {
      return onboardingRowToDto(draft);
    }
    const readStarted = Date.now();
    let result: Awaited<ReturnType<ItemDefaultsProvider>> | null = null;
    try {
      result = await withinDeadline(
        this.#defaultsProvider(ctx, request),
        this.#readDeadlineMs("start"),
        "the label read",
      );
    } catch (error) {
      // No reader set up: the photo is kept, with nothing read from it.
      if (!isActorError(error) || error.reason !== "AI_UNCONFIGURED") {
        throw error;
      }
    }
    const read =
      result !== null && Object.keys(result.defaults).length > 0
        ? result
        : null;
    const detected = result?.detectedItemType ?? null;
    if (
      result !== null &&
      read === null &&
      detected !== null &&
      detected !== request.itemType
    ) {
      // F-227: read against another kind's words. The caller asks again as
      // the kind it is, so nothing is stored yet.
      return {
        ...onboardingRowToDto(draft),
        defaults: jsonOrNull(result.defaults),
        detectedItemType: detected,
      };
    }
    const defaults =
      read === null
        ? null
        : draft.status === "COMPLETED"
          ? await this.#withLookAlikes(ctx, request, read, readStarted)
          : read.defaults;
    const stored = await this.tx(async (tx) => {
      const [now] = await tx
        .select()
        .from(itemOnboardings)
        .where(eq(itemOnboardings.id, draft.id))
        .for("update");
      if (
        now === undefined ||
        CLOSED_ONBOARDING_STATUSES.some((status) => status === now.status)
      ) {
        return now;
      }
      const [written] = await tx
        .update(itemOnboardings)
        .set({
          backLabelImageId,
          ...(read === null || defaults === null
            ? {}
            : {
                defaults: { ...defaults, ...answersKept(now) },
                rawDefaults: read.raw,
                aiModel: read.model,
                confidence: read.confidence,
              }),
        })
        .where(eq(itemOnboardings.id, draft.id))
        .returning();
      return written;
    });
    return onboardingRowToDto(stored ?? draft);
  }

  /**
   * YA-1: a back label's read is written to this row from another id's turn
   * (`#readIntoDraft`), so the copy an activation holds may be behind.
   */
  override async onActorMethodPre(): Promise<void> {
    await super.onActorMethodPre();
    await this.reload();
  }

  /**
   * X07: a session with nothing to read, so `confirm` can create an item the
   * person typed or carried over from a menu line — wine, beer, spirit and
   * coffee rows require an `item_onboarding_id`. No photograph, no barcode,
   * no model call: the row stays `START`, which is exactly what it is, rather
   * than going through `start` and being marked `FAILED` for having nothing
   * to read. Idempotent on the key; the same id opened as another type is a
   * caller mistake, refused before anything is written.
   */
  async openDraft(ctx: Ctx, input: OpenDraftInput): Promise<ItemOnboardingDto> {
    requireUuid(this.key, "onboardingId");
    const userId = ctx.viewerId;
    if (userId === null) {
      throw new ForbiddenError("sign in to add an item to the catalog");
    }
    if (!isItemType(input.itemType)) {
      throw new ValidationError(`"${input.itemType}" is not an item type`);
    }
    const existing = this.aggregate;
    if (existing === null) {
      await this.tx(async (tx) => {
        await tx
          .insert(itemOnboardings)
          .values({
            id: this.key,
            userId,
            itemType: input.itemType,
            status: "START",
          })
          .onConflictDoNothing({ target: itemOnboardings.id });
      });
      await this.reload();
    }
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    const dto = onboardingRowToDto(aggregate.row);
    if (dto.itemType !== input.itemType) {
      throw new ValidationError(
        `onboarding ${this.key} was opened as a ${dto.itemType.toLowerCase()}, ` +
          `not a ${input.itemType.toLowerCase()}; open a new draft for another type`,
      );
    }
    return dto;
  }

  /**
   * J-44 (MC-import): an imported row the catalogue did not match, as a
   * draft — `openDraft` and `saveDraft` in one write, with source `import`.
   *
   * The cellar is authorized like `saveDraft`'s, against the caller, who
   * owns the draft. Idempotent on the key, which `CellarActor.importItems`
   * derived from (owner, cellar, importId, rowIndex): an existing row is
   * answered as it is — a draft finished or deleted since is not brought
   * back — and one at that id that is somebody else's is absent.
   */
  async openImportDraft(
    ctx: Ctx,
    input: OpenImportDraftInput,
  ): Promise<ItemOnboardingDto> {
    requireUuid(this.key, "onboardingId");
    const userId = ctx.viewerId;
    if (userId === null) {
      throw new ForbiddenError("sign in to import into a cellar");
    }
    if (input.itemType !== null && !isItemType(input.itemType)) {
      throw new ValidationError(`"${input.itemType}" is not an item type`);
    }
    // V2-1: with no kind the row is stored as a wine, the kind a year is kept
    // as, and its name as what was read, which is what makes To finish ask
    // "What is it?" (`toFinishReasonOf`) before it can be added.
    const itemType = input.itemType ?? "WINE";
    // The cellar checked the row's name with its spacing collapsed
    // (`cellar-import.ts`'s `nameOf`), so the draft keeps that name: raw, a
    // name the cellar passed could fail here on every retry (F-2).
    const name = draftText(
      typeof input.name === "string"
        ? input.name.replace(/\s+/g, " ")
        : input.name,
      "name",
    );
    if (name === null) {
      throw new ValidationError("an imported draft needs a name");
    }
    const maker = draftText(
      typeof input.maker === "string"
        ? input.maker.replace(/\s+/g, " ")
        : input.maker,
      "brandName",
    );
    const vintage = input.vintage ?? null;
    if (
      vintage !== null &&
      (!Number.isInteger(vintage) || vintage < 1000 || vintage > 9999)
    ) {
      throw new ValidationError("vintage must be a year");
    }
    const quantity = quantityOf(input.quantity) ?? 1;
    const cellarId = requireUuid(input.cellarId, "cellarId").toLowerCase();
    if (this.aggregate === null) {
      await this.#requireCellarWriteAccess(cellarId, userId);
      const vintageKey = VINTAGE_READ_KEY[itemType];
      const dated = vintage !== null && vintageKey !== null;
      const fields: SaveDraftFields = {
        name,
        description: null,
        country: null,
        brandName: maker,
        attributes: dated
          ? datedAttributes(itemType, { [vintageKey]: String(vintage) })
          : null,
      };
      await this.tx(async (tx) => {
        // R-121: the preview's own lookup, so the draft asks about the same
        // look-alikes; a row that is sure or new by now keeps none.
        const [match] =
          input.askWhichOne === true
            ? await matchImportRows(tx, [
                { rowIndex: 0, name, itemType: input.itemType, vintage },
              ])
            : [];
        const unsure = match?.status === "CHECK" ? match.candidates : [];
        const defaults = {
          ...(input.itemType === null ? { name } : {}),
          ...(unsure.length === 0
            ? {}
            : {
                [CATALOG_CANDIDATES_KEY]: unsure.map((candidate) => ({
                  type: candidate.itemType,
                  id: candidate.itemId,
                  confidence: candidate.score,
                })),
              }),
        };
        await tx
          .insert(itemOnboardings)
          .values({
            id: this.key,
            userId,
            itemType,
            status: "NEEDS_DETAILS",
            source: "import",
            ...(Object.keys(defaults).length === 0 ? {} : { defaults }),
            cellarId,
            draftFields: fields,
            displayName: name,
            displayMaker: maker,
            vintageAnswer: dated ? "VINTAGE" : "UNANSWERED",
            quantity,
          })
          .onConflictDoNothing({ target: itemOnboardings.id });
      });
      await this.reload();
    }
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    return onboardingRowToDto(aggregate.row);
  }

  /**
   * SV-B · MC-drafts (L6): keep an unfinished bottle on the account.
   *
   * Owner only (`requireVisible`: someone else's draft is absent). The cellar
   * it is aimed at is authorized like `confirm`'s, against the onboarding's
   * owner, because `confirm` from this row later falls back to it. Every
   * saved draft becomes `NEEDS_DETAILS`, floor met or not (FR-1), and stays
   * listed until `confirm`.
   * A closed session — `CONFIRMED`, `MATCHED` — is refused: its bottle is
   * filed already. Writes no outbox row: nothing downstream exists yet.
   * With no input at all it is {@link #keepRead}.
   */
  async saveDraft(ctx: Ctx, input: SaveDraftInput): Promise<ItemOnboardingDto> {
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    const { row } = aggregate;
    if (isBareSave(input)) return await this.#keepRead(row);
    if (row.status === "CONFIRMED" || row.status === "MATCHED") {
      throw new ConflictError(
        `onboarding ${this.key} is closed (${row.status}): its bottle is filed already`,
      );
    }
    if (row.status === "DISCARDED") {
      throw new ConflictError(`draft ${this.key} was deleted`);
    }
    const details = [
      input.fields,
      input.confirmedFields,
      input.vintageAnswer,
    ].filter((part) => part != null).length;
    const countOnly = details === 0 && input.itemType == null;
    if (!countOnly && details !== 3) {
      throw new ValidationError(
        "fields, confirmedFields and vintageAnswer go together, and an itemType needs them",
      );
    }
    // WM-5: a caller that names no cellar keeps the draft's own, which may be
    // newer than its page. "No cellar", chosen, is one it has no more.
    const asked =
      input.cellarId === undefined && input.noCellar === true
        ? null
        : input.cellarId;
    const cellarId =
      asked === undefined || asked === null
        ? null
        : requireUuid(asked, "cellarId");
    if (cellarId !== null) {
      await this.#requireCellarWriteAccess(cellarId, row.userId);
    }
    // H5-4: the kind the person chose for an `UNKNOWN_KIND` draft; `confirm`
    // creates the item from `item_type`, so this is what it is finished as.
    const itemType =
      input.itemType === undefined || input.itemType === null
        ? null
        : input.itemType;
    if (itemType !== null && !isItemType(itemType)) {
      throw new ValidationError(`"${itemType}" is not an item type`);
    }
    const quantity = quantityOf(input.quantity);
    const aim = {
      ...(quantity === null ? {} : { quantity }),
      ...(asked === undefined ? {} : { cellarId }),
      ...noCellarOf(cellarId, input.noCellar),
      ...(await this.#photoPlaceOf(input, row.userId)),
      ...byHand(),
    };
    // VM-2: a count or a cellar says nothing of the rest, `Which one?`
    // included, so a page that is behind can't write it over.
    if (countOnly) {
      await this.tx(async (tx) => {
        await tx
          .update(itemOnboardings)
          .set(aim)
          .where(eq(itemOnboardings.id, this.key));
      });
      await this.reload();
      return onboardingRowToDto(this.requireAggregate().row);
    }
    const { vintageAnswer } = input;
    if (!isVintageAnswer(vintageAnswer)) {
      throw new ValidationError(
        "vintageAnswer must be VINTAGE, NON_VINTAGE or UNANSWERED",
      );
    }
    const answers = await answeredColumns(this.db, row, {
      itemType,
      fields: draftFieldsOf(input.fields),
      confirmedFields: confirmedFieldsOf(input.confirmedFields),
      vintageAnswer,
      match: matchAnswerOf(input.fields, row.defaults),
    });
    // FR-1: every draft set aside is listed until it is finished or deleted,
    // whatever the floor says. Beer, coffee, sake and tea need only a name to
    // confirm, so a floor check here hid a named one from Needs details; what
    // it still lacks (maker, strength, vintage) is the client's fuller list.
    const status: OnboardingStatus = "NEEDS_DETAILS";
    // F-84 (FR-12): a failed read's reason is its own column, which a saved
    // draft clears; `defaults` never held it.
    await this.tx(async (tx) => {
      await tx
        .update(itemOnboardings)
        .set({
          status,
          readFailure: null,
          ...answers,
          ...aim,
          imageId: row.frontLabelImageId,
        })
        .where(eq(itemOnboardings.id, this.key));
    });
    await this.reload();
    return onboardingRowToDto(this.requireAggregate().row);
  }

  /**
   * LB36: the person left while the label was being read, and nobody can say
   * what came of it: the page may be gone. A read nobody answered becomes a
   * draft holding what it read, in the kind the label says, none of it
   * confirmed. One that lists by itself (`Which one?`, a photo that couldn't
   * be read) or that was saved or closed since stays as it is, and one whose
   * bottles went in after all is matched, not a draft.
   */
  async #keepRead(row: OnboardingRow): Promise<ItemOnboardingDto> {
    if (isClosed(row)) return onboardingRowToDto(row);
    const filed = await this.#requireNoBottleYet([]).then(
      () => false,
      (error: unknown) => {
        if (error instanceof ConflictError) return true;
        throw error;
      },
    );
    if (filed) return await this.#write({ status: "MATCHED", ...byHand() });
    const dto = onboardingRowToDto(row);
    if (
      (row.status !== "COMPLETED" && row.status !== "START") ||
      toFinishReasonOf(dto, false) !== null
    ) {
      return dto;
    }
    const itemType: ItemType =
      detectedItemTypeOf(row.rawDefaults) ??
      (row.itemType.toUpperCase() as ItemType);
    const read = unsavedFields(row);
    const attributes = await attributesAs(this.db, itemType, read.attributes);
    const year = DRAFT_KINDS[itemType].vintage
      ? vintageOf(read.attributes.vintage)
      : undefined;
    return await this.#write({
      status: "NEEDS_DETAILS",
      itemType,
      draftFields: { ...read, attributes },
      displayName: read.name,
      displayMaker: read.brandName,
      vintageAnswer:
        year === undefined
          ? "UNANSWERED"
          : year === "NV"
            ? "NON_VINTAGE"
            : "VINTAGE",
      imageId: row.frontLabelImageId,
      ...byHand(),
    });
  }

  async #write(
    columns: Partial<typeof itemOnboardings.$inferInsert>,
  ): Promise<ItemOnboardingDto> {
    await this.tx(async (tx) => {
      await tx
        .update(itemOnboardings)
        .set(columns)
        .where(eq(itemOnboardings.id, this.key));
    });
    await this.reload();
    return onboardingRowToDto(this.requireAggregate().row);
  }

  /**
   * WM-1: an open draft whose bottles are in a cellar already was answered
   * another way (`Which one?`) and its close is still to land. Finishing it
   * now would create an item its bottles can't be filed as. Any cellar counts,
   * so the refusal names neither it nor the item. An undone finish moved the
   * ids on (`reopenCount`), so what it left behind doesn't count.
   *
   * Nor may they have come as one of the draft's batches (`draftBatchIds`),
   * whose bottles have ids of their own. A bottle carries its batch only until
   * the person pours, moves or edits it; the batch's entries go on naming it,
   * for the week a batch is kept. So it is asked both ways. An add still on
   * its way counts, and an undone one doesn't: its bottles are gone.
   *
   * Not for `closeAsMatched`: an answered `Which one?` adds first and closes
   * after (L66).
   */
  async #requireNoBottleYet(alsoIds: readonly string[]): Promise<void> {
    const { reopenCount, userId } = this.requireAggregate().row;
    const ids = Array.from({ length: ONBOARDING_QUANTITY_MAX }, (_, n) =>
      draftBottleId(this.key, reopenCount, n),
    );
    const [filed] = await this.db
      .select({ id: cellarItems.id })
      .from(cellarItems)
      .where(inArray(cellarItems.id, [...new Set([...ids, ...alsoIds])]))
      .limit(1);
    if (
      filed !== undefined ||
      (await this.#addedAsBatch(userId, draftBatchIds(this.key, reopenCount)))
    ) {
      throw new ConflictError(
        `onboarding ${this.key} has a bottle filed already`,
      );
    }
  }

  /** Whether one of these batches of `userId`'s has, or is adding, a bottle. */
  async #addedAsBatch(
    userId: string,
    batchIds: readonly string[],
  ): Promise<boolean> {
    const ids = sql`${sql.param([...batchIds])}::uuid[]`;
    const { rows } = await this.db.execute<{ readonly added: boolean }>(sql`
      select exists (
        select 1 from ${cellarItems} c
        where c.created_by = ${userId} and c.batch_id = any(${ids})
      ) or exists (
        select 1 from ${batchEntries} e
        join ${jobs} j on j.id = e.batch_id
        where j.id = any(${ids})
          and j.created_by = ${userId}
          and (
            (j.status = 'running' and e.status = 'PENDING')
            or exists (
              select 1 from ${cellarItems} c where c.id = any(e.bottle_ids)
            )
          )
      ) as added
    `);
    return rows[0]?.added !== false;
  }

  /** The stored proposal. Never calls the model — that is `start`'s job. */
  async defaults(ctx: Ctx): Promise<ItemOnboardingDto> {
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    return onboardingRowToDto(aggregate.row);
  }

  /**
   * Turn an accepted proposal into an item — and, optionally, a brand link and
   * a cellar item.
   *
   * See the module doc for which of the four calls is synchronous and why, and
   * for why the minted ids are deterministic. The short-circuit below is the
   * fast path; the deterministic ids are what make correctness not depend on
   * it.
   */
  async confirm(
    ctx: Ctx,
    input: ConfirmOnboardingInput,
  ): Promise<ConfirmOnboardingResult> {
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    // H-133: a deleted draft creates nothing, even from a tab still open on it.
    if (aggregate.row.status === "DISCARDED") {
      throw new ConflictError(`draft ${this.key} was deleted`);
    }
    // R-32: its bottle is a catalogue item's, filed already.
    if (aggregate.row.status === "MATCHED") {
      throw new ConflictError(
        `onboarding ${this.key} is closed (MATCHED): its bottle is filed already`,
      );
    }

    const itemType = onboardingRowToDto(aggregate.row).itemType;
    // VM-2: a caller with no new name leaves the draft's own.
    const stored = aggregate.row.draftFields;
    const name = (
      input.name ??
      draftText(isPlainObject(stored) ? stored.name : null, "name") ??
      ""
    ).trim();
    if (name.length === 0) {
      throw new ValidationError("item name must not be blank");
    }
    // Before anything is registered or enqueued: a refusal leaves the draft
    // open, where the same value refused in delivery loses the bottle.
    const attributes = answered(
      datedAttributes(itemType, input.attributes ?? {}),
    );
    requireItemLimits(itemType, { name, attributes });

    // F-209: a finish undone (`reopenDraft`) left its item behind, and
    // `ItemActor.create` is a no-op on an id it already holds; each undone
    // finish moves the derived ids on, so finishing again creates the item
    // from the fields as they now stand. Still a pure function of the row.
    const undone = finishesUndoneOf(aggregate.row.defaults);
    const itemId = requireUuid(
      input.itemId ?? finishItemId(this.key, undone),
      "itemId",
    );
    const item: ItemRef = { type: itemType, id: itemId };
    // SV-B: a saved draft remembers where it was going; an explicit `null`
    // still means "no cellar".
    const wantedCellar =
      input.cellarId === undefined ? aggregate.row.cellarId : input.cellarId;
    const cellarId =
      wantedCellar === null ? null : requireUuid(wantedCellar, "cellarId");
    const confirmedFields =
      input.confirmedFields === undefined || input.confirmedFields === null
        ? null
        : confirmedFieldsOf(input.confirmedFields);
    // CAPTURE-13: a finished session answers with the count its finish wrote,
    // so a second tap or a retry never names (or adds) more bottles.
    const asked = quantityOf(input.quantity);
    const quantity =
      asked === null || aggregate.row.status === "CONFIRMED"
        ? aggregate.row.quantity
        : asked;
    // R-32: the same ids every way of finishing this draft uses.
    const cellarItemIds =
      cellarId === null
        ? []
        : Array.from({ length: quantity }, (_, n) =>
            n === 0 && input.cellarItemId != null
              ? requireUuid(input.cellarItemId, "cellarItemId")
              : draftBottleId(this.key, aggregate.row.reopenCount, n),
          );
    const cellarItemId = cellarItemIds[0] ?? null;

    // Only when the caller supplied one: the derived id is minted from
    // `this.key`, so it can only ever name this onboarding's own item.
    if (input.itemId !== undefined && input.itemId !== null) {
      await this.#requireItemNotAnotherUsers(item, aggregate.row.userId);
    }

    // E5a — **the cross-tenant hole.** `cellarId` is the caller's, and until
    // this line nothing had asked whose cellar it is. See
    // `#requireCellarWriteAccess` for why the check cannot live at the far end
    // of the outbox row it guards. It runs before the short-circuit below so
    // that a second `confirm` naming somebody else's cellar is refused rather
    // than answered with a derived `cellarItemId`.
    if (cellarId !== null) {
      await this.#requireCellarWriteAccess(cellarId, aggregate.row.userId);
    }

    // `item_onboardings.barcode` is the code as scanned or typed, kept beside
    // the `barcode_type` it was scanned as. What the item carries — and what
    // this returns, on both paths — is its canonical spelling, the key
    // `BarcodeActor` owns (`packages/contracts/src/barcodes.ts`); with the raw
    // one, an EAN-13 scan of a code registered as UPC-A would name a
    // `barcodes` row that does not exist.
    const barcode =
      aggregate.row.barcode === null
        ? null
        : barcodeActorId(aggregate.row.barcode, aggregate.row.barcodeType);

    // Already confirmed: return the same answer and enqueue nothing. The
    // deterministic ids above make this an optimisation rather than the
    // correctness boundary.
    if (aggregate.row.status === "CONFIRMED") {
      return {
        onboardingId: this.key,
        item,
        brandId:
          input.brandName === undefined || input.brandName === null
            ? null
            : (await this.#resolveBrand(ctx, input.brandName)).id,
        cellarItemId,
        cellarItemIds,
        barcode,
        alreadyFinished: true,
      };
    }

    await this.#requireNoBottleYet(cellarItemIds);

    const country = input.country?.trim() ? input.country : null;
    await requireItemFits(this.db, itemType, country, attributes);

    // §8.5's synchronous allow-list, both find-or-create and therefore safe to
    // repeat. Done before the transaction because both are remote calls.
    if (barcode !== null) {
      await this.#ensureBarcode(ctx, barcode, aggregate.row.barcodeType);
    }
    const brandId =
      input.brandName === undefined ||
      input.brandName === null ||
      input.brandName.trim().length === 0
        ? null
        : (await this.#resolveBrand(ctx, input.brandName)).id;

    const createPayload: CreateItemInput = {
      name,
      description: input.description ?? null,
      country,
      barcodeCode: barcode,
      itemOnboardingId: this.key,
      // `create` runs as `system` from the outbox, and a system call has no
      // viewer to attribute the row to — hence `createdById` on the payload.
      createdById: aggregate.row.userId,
      [ITEM_ATTRIBUTE_KEY[itemType]]: attributes,
    };

    /**
     * A7c (1) — **the validation has to happen here, not only in
     * `ItemActor.create`.**
     *
     * `create` is reached through the outbox (§8.5: entity → entity), so a
     * `NOT NULL` violation raised inside it is raised during *delivery*: this
     * method has already returned success, the row retries for ~17 minutes and
     * dead-letters where only Grafana looks, and the item never appears.
     * `requireItemAttributes` is the same check `create` runs, run against the
     * payload we are about to enqueue, before the transaction opens — so the
     * caller gets a `ValidationError` naming the field it left out.
     */
    requireItemAttributes(itemType, createPayload);

    await this.tx(async (tx) => {
      await tx
        .update(itemOnboardings)
        .set({
          status: "CONFIRMED",
          quantity,
          ...finishedAs(itemType, aggregate.row, input, name, cellarId),
          ...noCellarOf(cellarId, input.noCellar),
          ...(cellarId === null && input.noCellar === true
            ? { cellarId: null }
            : {}),
          ...(confirmedFields === null ? {} : { confirmedFields }),
          ...byHand(),
        })
        .where(eq(itemOnboardings.id, this.key));

      // §1.4: the status change and every follow-up commit together. Order is
      // `outbox.seq` (A7b), so the first attempts run create → linkBrand →
      // addItem; a retry that overtakes fails on the foreign key and is
      // retried, which is the contract, not a bug.
      await enqueueOutbox(
        tx,
        OUTBOX_TARGETS["ItemActor.create"],
        {
          targetId: itemActorId(item),
          payload: createPayload,
        },
        { attributeTo: ctx },
      );
      if (brandId !== null) {
        await enqueueOutbox(
          tx,
          OUTBOX_TARGETS["ItemActor.linkBrand"],
          {
            targetId: itemActorId(item),
            payload: { brandId, isPrimary: true },
          },
          { attributeTo: ctx },
        );
      }
      for (const id of cellarId === null ? [] : cellarItemIds) {
        await enqueueOutbox(
          tx,
          OUTBOX_TARGETS["CellarActor.addItem"],
          {
            targetId: cellarId ?? "",
            payload: {
              item: { type: item.type, id: item.id },
              cellarItemId: id,
              createdBy: aggregate.row.userId,
              // `cellar_item_source`'s allowed values (contracts
              // `CELLAR_ITEM_SOURCES`) have no "onboarding" member; the
              // onboarding flow is the manual add path.
              sourceType: "manual",
            },
          },
          { attributeTo: ctx },
        );
      }
    });
    await this.reload();

    return {
      onboardingId: this.key,
      item,
      brandId,
      cellarItemId,
      cellarItemIds,
      barcode,
      alreadyFinished: false,
    };
  }

  /**
   * The person filed a bottle of an item the catalogue already held (the
   * quick-add countdown, or "Is it this one? +1 bottle"), so this session
   * creates nothing: mark it `MATCHED` rather than leave it `COMPLETED`,
   * indistinguishable from one somebody walked away from.
   *
   * Owner only, like every other method here. Idempotent. A session that has
   * already `CONFIRMED` an item of its own keeps that status: `confirm`
   * short-circuits on it, and its item references this row.
   *
   * H5-202: a close carrying `expectedReopenCount` below the session's
   * `reopenCount` was decided before a `reopenDraft` landed (a retry, another
   * tab), so it is late: closing would take the draft Undo put back off To
   * finish. It returns the session unchanged instead.
   */
  async closeAsMatched(
    ctx: Ctx,
    input: CloseAsMatchedInput = {},
  ): Promise<ItemOnboardingDto> {
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    const expected = input.expectedReopenCount;
    if (
      expected !== undefined &&
      (!Number.isSafeInteger(expected) || expected < 0)
    ) {
      throw new ValidationError(
        "expectedReopenCount must be a whole number, 0 or more",
      );
    }
    if (
      aggregate.row.status === "CONFIRMED" ||
      aggregate.row.status === "MATCHED" ||
      (expected !== undefined && expected !== aggregate.row.reopenCount)
    ) {
      return onboardingRowToDto(aggregate.row);
    }
    await this.tx(async (tx) => {
      await tx
        .update(itemOnboardings)
        .set({ status: "MATCHED", ...byHand() })
        .where(eq(itemOnboardings.id, this.key));
    });
    await this.reload();
    return onboardingRowToDto(this.requireAggregate().row);
  }

  /**
   * F-209: Undo on a finished To finish row (contract doc). The bottle is the
   * caller's to take out first; this puts the session back to `NEEDS_DETAILS`
   * with its read, draft fields, kind and cellar untouched, so it lists on To
   * finish again as it was finished (R-97). A `CONFIRMED` session's item stays (nothing
   * deletes items), so the undone count moves `confirm`'s derived ids on.
   *
   * F-7: Undo on a deleted draft too. To finish sends `discardDraft` the
   * moment the owner deletes, so nothing is left pending when the page goes;
   * this takes a `DISCARDED` session back to `NEEDS_DETAILS` with its fields
   * as they were (a discard wrote only the status).
   */
  async reopenDraft(ctx: Ctx): Promise<ItemOnboardingDto> {
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    const { row } = aggregate;
    if (row.status === "NEEDS_DETAILS") return onboardingRowToDto(row);
    if (
      row.status !== "CONFIRMED" &&
      row.status !== "MATCHED" &&
      row.status !== "DISCARDED"
    ) {
      throw new ConflictError(
        `onboarding ${this.key} is not finished (${row.status}): there is nothing to undo`,
      );
    }
    const stored =
      typeof row.defaults === "object" &&
      row.defaults !== null &&
      !Array.isArray(row.defaults)
        ? (row.defaults as Record<string, unknown>)
        : {};
    const defaults =
      row.status === "CONFIRMED"
        ? {
            defaults: {
              ...stored,
              [FINISHES_UNDONE_KEY]: finishesUndoneOf(row.defaults) + 1,
            },
          }
        : row.status === "MATCHED"
          ? { defaults: withoutMatch(row.defaults) }
          : {};
    await this.tx(async (tx) => {
      await tx
        .update(itemOnboardings)
        .set({
          status: "NEEDS_DETAILS",
          ...defaults,
          // YA-4: a deleted draft filed nothing, so its bottles' ids stay: one
          // of them in a cellar already is still known as this draft's.
          ...(row.status === "DISCARDED"
            ? {}
            : { reopenCount: sql`${itemOnboardings.reopenCount} + 1` }),
          ...byHand(),
        })
        .where(eq(itemOnboardings.id, this.key));
    });
    await this.reload();
    return onboardingRowToDto(this.requireAggregate().row);
  }

  /* -- batches (qa2 PR 2), from `BottleBatchJobActor` ---------------------- */

  /**
   * D1: closes a ready draft for a batch and answers with everything its
   * drink and bottles are made from, which the batch then writes itself.
   * `confirm`'s checks and `confirm`'s ids, without its outbox rows.
   *
   * D9: a drink the catalog holds by now is not made twice. The draft closes
   * `MATCHED` onto it (`exists`), as a person's own "Is it this one?" does.
   *
   * The draft's fields stay as they are, so one put back is as it was. For a
   * check-in it closes with its form's, as `confirm` does (R-97), and keeps
   * the cellar it was aimed at though it goes in none.
   */
  async claimForBatch(
    ctx: Ctx,
    input: ClaimDraftInput,
  ): Promise<ClaimDraftResult> {
    requireBatchRunner(ctx, input.actorUserId, "claimForBatch");
    const batchId = requireUuid(input.batchId, "batchId").toLowerCase();
    const held = this.aggregate?.row;
    if (held === undefined || held.userId !== input.actorUserId) {
      return refusedClaim("NOT_FOUND");
    }
    const repeat = isFiled(held) && held.batchId === batchId;
    if (!repeat && isClosed(held)) {
      // R-404: filed by another device or way, or thrown away.
      return refusedClaim(isFiled(held) ? "ALREADY_THERE" : "NOT_FOUND");
    }
    const { row, answers } =
      input.checkIn == null
        ? { row: held, answers: {} }
        : await draftForCheckIn(this.db, held, input.checkIn);
    if (!repeat) {
      if (draftNeedOf(onboardingRowToDto(row)) !== null) {
        return refusedClaim("NOT_READY");
      }
      if (row.cellarId !== null) {
        // The panel's `NO_CELLAR`: a co-owner removed since, say.
        const cellar = await loadCellarAccess(this.db, row.cellarId);
        if (cellar === null || !isCellarOwner(cellar, row.userId)) {
          return refusedClaim("NOT_READY");
        }
      }
    }
    try {
      return await this.#claim(ctx, row, batchId, repeat, answers);
    } catch (error) {
      // What `confirm` would refuse, for the person to put right.
      if (isActorError(error) && error.code === "VALIDATION") {
        return refusedClaim("NOT_READY");
      }
      if (isActorError(error) && error.code === "CONFLICT") {
        return refusedClaim("CHANGED");
      }
      throw error;
    }
  }

  /** `answers`: what of `row` is new, and stored as the draft closes. */
  async #claim(
    ctx: Ctx,
    row: OnboardingRow,
    batchId: string,
    repeat: boolean,
    answers: Partial<OnboardingRow>,
  ): Promise<ClaimDraftResult> {
    const dto = onboardingRowToDto(row);
    const { itemType } = dto;
    const fields = isPlainObject(row.draftFields) ? row.draftFields : {};
    const words = (key: string): string | null => {
      const value = fields[key];
      return typeof value === "string" && value.trim() !== ""
        ? value.trim()
        : null;
    };
    const name = words("name");
    if (name === null) throw new ValidationError("item name must not be blank");
    const attributes = {
      ...answered(
        datedAttributes(
          itemType,
          isPlainObject(fields.attributes) ? fields.attributes : {},
        ),
      ),
      // "No vintage" is an answer, which the wine's row takes as `null` (X19).
      ...(itemType === "WINE" && row.vintageAnswer === "NON_VINTAGE"
        ? { vintage: null }
        : {}),
    };
    const country = words("country");
    const barcode =
      row.barcode === null
        ? null
        : barcodeActorId(row.barcode, row.barcodeType);
    const create: CreateItemInput = {
      name,
      description: words("description"),
      country,
      barcodeCode: barcode,
      itemOnboardingId: this.key,
      createdById: row.userId,
      [ITEM_ATTRIBUTE_KEY[itemType]]: attributes,
    };
    const bottleIds =
      row.cellarId === null
        ? []
        : Array.from({ length: row.quantity }, (_, n) =>
            draftBottleId(this.key, row.reopenCount, n),
          );
    if (!repeat) {
      requireItemLimits(itemType, { name, attributes });
      await requireItemFits(this.db, itemType, country, attributes);
      requireItemAttributes(itemType, create);
      await this.#requireNoBottleYet(bottleIds);
    }

    // A repeat of a claim that made its own drink goes on making that one.
    const known =
      repeat && row.status === "CONFIRMED"
        ? null
        : ((repeat ? await this.#filedAs(bottleIds) : null) ??
          (
            await catalogDrinksOf(
              this.db,
              [dto],
              await this.#madeBy(batchId, itemType),
            )
          ).get(this.key) ??
          null);
    const status = known === null ? "CONFIRMED" : "MATCHED";
    const brandName = known === null ? words("brandName") : null;
    // LB28: a drink of the person's own that has no code takes this one. The
    // draft says so, which is what lets an Undo take it off again.
    let giveCode =
      known !== null &&
      barcode !== null &&
      (await takesCode(this.db, known, row.userId));
    if (barcode !== null && (known === null || giveCode)) {
      try {
        await this.#ensureBarcode(ctx, barcode, row.barcodeType);
      } catch (error) {
        // A known drink does without the code: its bottles go in.
        if (known === null || !isActorError(error)) throw error;
        giveCode = false;
      }
    }
    const given =
      known !== null
        ? { defaults: withMatch(row.defaults, known.id, giveCode) }
        : {};
    const brandId =
      brandName === null ? null : (await this.#resolveBrand(ctx, brandName)).id;

    const [written] = await this.tx((tx) =>
      repeat && status === row.status && !giveCode
        ? tx
            .select(STAMP)
            .from(itemOnboardings)
            .where(eq(itemOnboardings.id, this.key))
        : tx
            .update(itemOnboardings)
            .set({
              ...answers,
              ...given,
              status,
              batchId,
              updatedAt: new Date(),
            })
            .where(eq(itemOnboardings.id, this.key))
            .returning(STAMP),
    );
    await this.reload();
    if (written === undefined) return refusedClaim("NOT_FOUND");
    return {
      claimed: {
        item: known ?? {
          type: itemType,
          id: finishItemId(this.key, finishesUndoneOf(row.defaults)),
        },
        exists: known !== null,
        create,
        brandId,
        cellarId: row.cellarId,
        bottleIds,
        // `confirm`'s: the onboarding flow is the manual add path.
        bottle: { sourceType: "manual" },
        labelFileId: row.frontLabelImageId,
        afterStamp: written.stamp,
      },
    };
  }

  /** The drinks of a kind the batch has made so far, on any page (LB20). */
  async #madeBy(batchId: string, itemType: ItemType): Promise<string[]> {
    const { rows } = await this.db.execute<{ readonly id: string }>(sql`
      select t.id::text as id
      from ${ITEM_TABLES[itemType]} t
      join ${itemOnboardings} d on d.id = t.item_onboarding_id
      where d.batch_id = ${batchId} and d.status = 'CONFIRMED'
    `);
    return rows.map(({ id }) => id);
  }

  /** The drink this draft's bottles were filed as, once they are. */
  #filedAs(bottleIds: readonly string[]): Promise<ItemRef | null> {
    return drinkIn(this.db, bottleIds);
  }

  /**
   * Undo of a finish this batch made, or of a claim whose bottles could not
   * go in: the draft is back on To finish as it was. With `discard`, a draft
   * the batch itself made is deleted instead (as `discardDraft` deletes).
   *
   * Told apart by `batch_id`, which every write of the person's own clears,
   * and not by `afterStamp` where the draft was filed: deleting its cellar
   * moves `updated_at` too, and says nothing about the finish. A repeat finds
   * the draft open already.
   */
  async reopenFromBatch(
    ctx: Ctx,
    input: ReopenDraftInput,
  ): Promise<BatchDraftResult> {
    requireBatchRunner(ctx, input.actorUserId, "reopenFromBatch");
    const batchId = requireUuid(input.batchId, "batchId").toLowerCase();
    const row = this.aggregate?.row;
    if (row === undefined || row.userId !== input.actorUserId) {
      return { status: "STAYED", code: "NOT_FOUND", afterStamp: null };
    }
    const changed = {
      status: "STAYED",
      code: "CHANGED",
      afterStamp: null,
    } as const;
    const target = input.discard ? "DISCARDED" : "NEEDS_DETAILS";
    if (isClosed(row) ? row.status === target : !input.discard) {
      return await this.#undone();
    }
    if (row.batchId !== batchId || row.status === "DISCARDED") return changed;
    const [written] = await this.tx((tx) =>
      tx
        .update(itemOnboardings)
        .set({
          status: target,
          ...(isFiled(row) ? unfiled(row) : {}),
          batchId: input.keep === true ? batchId : null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(itemOnboardings.id, this.key),
            eq(itemOnboardings.batchId, batchId),
            isFiled(row)
              ? undefined
              : sql`${itemOnboardings.updatedAt} = ${input.afterStamp}::timestamptz`,
          ),
        )
        .returning(STAMP),
    );
    await this.reload();
    return written === undefined
      ? changed
      : { status: "UNDONE", code: null, afterStamp: written.stamp };
  }

  async #undone(): Promise<BatchDraftResult> {
    const [now] = await this.db
      .select(STAMP)
      .from(itemOnboardings)
      .where(eq(itemOnboardings.id, this.key));
    return { status: "UNDONE", code: null, afterStamp: now?.stamp ?? null };
  }

  /**
   * An import's row as a draft (contract doc), whether it goes in next or
   * stays on To finish: `claimForBatch` says which.
   *
   * With `askWhichOne` it keeps the look-alikes the catalog has now, a sure
   * one too: the person was asked and has not said. Without, `[]`: the preview
   * found none, or they said it is none of these (LB20).
   */
  async openFromBatch(
    ctx: Ctx,
    input: OpenBatchDraftInput,
  ): Promise<BatchDraftResult> {
    requireBatchRunner(ctx, input.actorUserId, "openFromBatch");
    requireUuid(this.key, "onboardingId");
    const batchId = requireUuid(input.batchId, "batchId").toLowerCase();
    const refused = (code: BatchEntryCode): BatchDraftResult => ({
      status: "FAILED",
      code,
      afterStamp: null,
    });
    if (this.aggregate === null) {
      const row = parseBatchRow(input.row);
      const cellarId = requireUuid(input.cellarId, "cellarId").toLowerCase();
      const cellar = await loadCellarAccess(this.db, cellarId);
      if (cellar === null || !isCellarOwner(cellar, input.actorUserId)) {
        return refused("NOT_FOUND");
      }
      if (
        row.itemType !== null &&
        row.style !== null &&
        !(await attributeFits(
          this.db,
          row.itemType,
          DRAFT_KINDS[row.itemType].styleKey,
          row.style,
        ))
      ) {
        return refused("UNKNOWN_STYLE");
      }
      const { itemType, fields, vintageAnswer } = importedAnswers(row);
      const { name } = fields;
      await this.tx(async (tx) => {
        const [match] =
          row.askWhichOne && name !== null
            ? await matchImportRows(
                tx,
                [
                  {
                    rowIndex: 0,
                    name,
                    itemType: row.itemType,
                    vintage: row.vintage,
                    // Of look-alikes as near, that maker's first.
                    ...(row.maker === null ? {} : { maker: row.maker }),
                  },
                ],
                // R-336: a row that named another maker's drink asks of it too.
                { otherMakers: true },
              )
            : [];
        const defaults = {
          ...(row.itemType === null ? { [UNKNOWN_KIND_KEY]: true } : {}),
          ...(name === null
            ? {}
            : {
                [CATALOG_CANDIDATES_KEY]: (match?.candidates ?? []).map(
                  (candidate) => ({
                    type: candidate.itemType,
                    id: candidate.itemId,
                    confidence: candidate.score,
                  }),
                ),
              }),
        };
        await tx
          .insert(itemOnboardings)
          .values({
            id: this.key,
            userId: input.actorUserId,
            batchId,
            itemType,
            status: "NEEDS_DETAILS",
            source: "import",
            defaults,
            cellarId,
            draftFields: fields,
            displayName: name,
            displayMaker: fields.brandName,
            vintageAnswer,
            quantity: row.quantity,
          })
          .onConflictDoNothing({ target: itemOnboardings.id });
      });
      await this.reload();
    }
    const { row } = this.requireAggregate();
    if (row.userId !== input.actorUserId) return refused("NOT_FOUND");
    return {
      ...(await this.#undone()),
      status: "DONE",
      ...(row.batchId === batchId ? {} : { afterStamp: null }),
    };
  }

  /**
   * `SET_DRAFTS` (D15): one answer to an open draft, merged into what it
   * holds and confirmed, as if the person had picked it in the draft's own
   * form. Nothing else moves: `Which one?` and an unconfirmed name still ask.
   *
   * A kind is for a draft that has none (F3). One of another kind is skipped,
   * so a wine that only lacks its style is no beer for being picked with some.
   */
  async patchDraft(
    ctx: Ctx,
    input: PatchDraftInput,
  ): Promise<BatchDraftResult> {
    requireBatchRunner(ctx, input.actorUserId, "patchDraft");
    const batchId = requireUuid(input.batchId, "batchId").toLowerCase();
    const refused = (code: BatchEntryCode): BatchDraftResult => ({
      status: "FAILED",
      code,
      afterStamp: null,
    });
    const row = this.aggregate?.row;
    if (row === undefined || row.userId !== input.actorUserId) {
      return refused("NOT_FOUND");
    }
    if (isClosed(row)) return refused("CHANGED");
    // A repeat: this batch's own write is still the draft's last.
    if (row.batchId === batchId) {
      return { ...(await this.#undone()), status: "DONE" };
    }
    const { pick } = input;
    if ("kind" in pick) {
      const dto = onboardingRowToDto(row);
      if (
        dto.itemType !== pick.kind.itemType &&
        !isKindUnknown(dto.defaults) &&
        toFinishReasonOf(dto, false) !== "UNKNOWN_KIND"
      ) {
        return { status: "SKIPPED", code: "ALREADY_THERE", afterStamp: null };
      }
    }
    if ("cellarId" in pick) {
      const cellar = await loadCellarAccess(
        this.db,
        requireUuid(pick.cellarId, "cellarId"),
      );
      if (cellar === null || !isCellarOwner(cellar, row.userId)) {
        return refused("NOT_FOUND");
      }
    }
    const patch = await this.#picked(row, pick);
    if (typeof patch === "string") return refused(patch);
    const [written] = await this.tx((tx) =>
      tx
        .update(itemOnboardings)
        .set({ ...patch, batchId, updatedAt: new Date() })
        .where(
          and(
            eq(itemOnboardings.id, this.key),
            sql`${itemOnboardings.updatedAt} = ${input.stamp}::timestamptz`,
          ),
        )
        .returning(STAMP),
    );
    await this.reload();
    return written === undefined
      ? refused("CHANGED")
      : { status: "DONE", code: null, afterStamp: written.stamp };
  }

  /** What `pick` writes, or why the draft can't take it. */
  async #picked(
    row: OnboardingRow,
    pick: DraftPick,
  ): Promise<Partial<typeof itemOnboardings.$inferInsert> | BatchEntryCode> {
    if ("cellarId" in pick) return { cellarId: pick.cellarId, noCellar: null };

    const was = onboardingRowToDto(row).itemType;
    const type = "kind" in pick ? pick.kind.itemType : was;
    // A read nobody saved keeps what it read, unconfirmed, beside the answer.
    const read = isPlainObject(row.defaults) ? row.defaults : {};
    const saved = isPlainObject(row.draftFields)
      ? row.draftFields
      : unsavedFields(row);
    const had = isPlainObject(saved.attributes) ? saved.attributes : {};
    const attributes =
      type === was && row.draftFields !== null
        ? { ...had }
        : await attributesAs(this.db, type, had);
    let vintageAnswer = row.vintageAnswer;
    let confirmed = row.confirmedFields.filter(
      (key) => !(key in had) || key in attributes,
    );
    const answer = async (key: string, value: unknown): Promise<boolean> => {
      if (!(await attributeFits(this.db, type, key, value))) return false;
      requireItemLimits(type, { attributes: { [key]: value } });
      attributes[key] = value;
      confirmed = confirmedFieldsOf([...confirmed, key]);
      return true;
    };
    if ("kind" in pick) {
      if (
        vintageAnswer === "VINTAGE" &&
        "vintage" in had &&
        !("vintage" in attributes)
      ) {
        vintageAnswer = "UNANSWERED";
      }
      const style = pick.kind.style ?? null;
      if (
        style !== null &&
        !(await answer(DRAFT_KINDS[type].styleKey, style))
      ) {
        return "UNKNOWN_STYLE";
      }
    } else {
      const key = VINTAGE_READ_KEY[type];
      // Coffee and tea have no year.
      if (key === null) return "FAILED";
      if (pick.year.nonVintage === true) {
        delete attributes[key];
        vintageAnswer = "NON_VINTAGE";
        confirmed = confirmedFieldsOf([...confirmed, key]);
      } else {
        const year = datedAttributes(type, { [key]: pick.year.vintage })[key];
        if (!(await answer(key, year))) return "FAILED";
        vintageAnswer = "VINTAGE";
      }
    }
    const draftFields = { ...saved, attributes };
    return {
      draftFields,
      confirmedFields: confirmed,
      vintageAnswer,
      displayName: row.displayName ?? readWords(row, "name"),
      displayMaker: row.displayMaker ?? readWords(row, "brandName"),
      // FR-18: the chosen kind beside the read, so the row stops asking.
      ...("kind" in pick
        ? {
            itemType: type,
            defaults: { ...read, [CHOSEN_ITEM_TYPE_KEY]: type },
          }
        : {}),
    };
  }

  /**
   * Undo of {@link patchDraft}: only while its write is still the draft's
   * last. A repeat finds the draft as it was, and says so. An earlier batch
   * that had written the draft gets its mark back, so its own Undo still can.
   */
  async unpatchDraft(
    ctx: Ctx,
    input: UnpatchDraftInput,
  ): Promise<BatchDraftResult> {
    requireBatchRunner(ctx, input.actorUserId, "unpatchDraft");
    const batchId = requireUuid(input.batchId, "batchId").toLowerCase();
    const row = this.aggregate?.row;
    if (row === undefined || row.userId !== input.actorUserId) {
      return { status: "STAYED", code: "NOT_FOUND", afterStamp: null };
    }
    const before = storedBefore(input.before);
    // Its old cellar may be deleted by now, which leaves a draft in none.
    const cellarId =
      before.cellarId !== null &&
      (await loadCellarAccess(this.db, before.cellarId)) !== null
        ? before.cellarId
        : null;
    const was = draftBeforeOf({ ...before, cellarId });
    const mark = before.batchId ?? null;
    if (
      (row.batchId === null || row.batchId === mark) &&
      isDeepStrictEqual(draftBeforeOf(row), was)
    ) {
      return await this.#undone();
    }
    const [written] = await this.tx((tx) =>
      tx
        .update(itemOnboardings)
        .set({ ...was, batchId: mark, updatedAt: new Date() })
        .where(
          and(
            eq(itemOnboardings.id, this.key),
            eq(itemOnboardings.batchId, batchId),
            sql`${itemOnboardings.updatedAt} = ${input.afterStamp}::timestamptz`,
          ),
        )
        .returning(STAMP),
    );
    await this.reload();
    return written === undefined
      ? { status: "STAYED", code: "CHANGED", afterStamp: null }
      : { status: "UNDONE", code: null, afterStamp: written.stamp };
  }

  /**
   * CELLAR-14: Undo on a deleted cellar (contract doc). Every way it cannot
   * apply is a quiet return, never a throw: the outbox would retry a refusal
   * that can't clear. Read fresh, since the deleted cellar's foreign key
   * emptied `cellar_id` behind this activation's copy. `updated_at` stays:
   * the draft is as it was.
   */
  async returnToCellar(ctx: Ctx, input: ReturnToCellarInput): Promise<void> {
    requireSystem(ctx, "only the outbox puts a draft back in its cellar");
    const cellarId = requireUuid(input.cellarId, "cellarId").toLowerCase();
    await this.reload();
    const row = this.aggregate?.row;
    if (
      row === undefined ||
      row.cellarId !== null ||
      // VH-11: they have since said it goes in none.
      row.noCellar === true ||
      CLOSED_ONBOARDING_STATUSES.some((status) => status === row.status)
    ) {
      return;
    }
    const cellar = await loadCellarAccess(this.db, cellarId);
    if (cellar === null || !isCellarOwner(cellar, row.userId)) return;
    await this.tx(async (tx) => {
      await tx
        .update(itemOnboardings)
        .set({ cellarId })
        .where(eq(itemOnboardings.id, this.key));
    });
    await this.reload();
  }

  /**
   * H-133 (F-65): the owner deletes a draft (contract doc). Owner only, as
   * absent for anyone else. A status write, not a row delete: an item row
   * references its onboarding (`ON DELETE RESTRICT`), and a kept row is what
   * lets a late `confirm` from another tab be refused instead of starting
   * over. Every draft list and count reads `NEEDS_DETAILS`, so this leaves
   * them all. Writes no outbox row: nothing downstream exists.
   */
  async discardDraft(ctx: Ctx): Promise<ItemOnboardingDto> {
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    const { status } = aggregate.row;
    if (status === "DISCARDED") return onboardingRowToDto(aggregate.row);
    if (status === "CONFIRMED" || status === "MATCHED") {
      throw new ConflictError(
        `onboarding ${this.key} is closed (${status}): its bottle is filed already`,
      );
    }
    await this.tx(async (tx) => {
      await tx
        .update(itemOnboardings)
        .set({ status: "DISCARDED", ...byHand() })
        .where(eq(itemOnboardings.id, this.key));
    });
    await this.reload();
    return onboardingRowToDto(this.requireAggregate().row);
  }

  /**
   * VF-3: Undo on an import, one draft (contract doc). Untouched is decided in
   * the write itself: an import writes its draft once, so any later write
   * moved `updated_at` off `created_at`. A status write like `discardDraft`,
   * so a replay of the import still finds the row and does not bring it back.
   */
  async takeBackImportDraft(ctx: Ctx): Promise<TakenBackDraft> {
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    if (aggregate.row.status === "DISCARDED") return { outcome: "gone" };
    const taken = await this.tx((tx) =>
      tx
        .update(itemOnboardings)
        .set({ status: "DISCARDED", updatedAt: new Date() })
        .where(
          and(
            eq(itemOnboardings.id, this.key),
            eq(itemOnboardings.source, "import"),
            eq(itemOnboardings.status, "NEEDS_DETAILS"),
            eq(itemOnboardings.updatedAt, itemOnboardings.createdAt),
          ),
        )
        .returning({ id: itemOnboardings.id }),
    );
    if (taken.length === 0) return { outcome: "kept" };
    await this.reload();
    return { outcome: "removed" };
  }

  /**
   * H-133 (F-71): one turn signs a page of draft pictures (contract doc). One
   * statement finds which of the ids are the viewer's own onboardings whose
   * picture is a verified file the viewer uploaded; each is signed in
   * process under one window, so the URLs are the ones `FileActor.presignRead`
   * hands out for the same file. Addressed at the viewer's own id, which names
   * no onboarding, and refused for anyone else.
   */
  async draftImageUrls(
    ctx: Ctx,
    filter: DraftImageBatchFilter,
  ): Promise<readonly (ReadTarget | null)[]> {
    const viewer = requireSignedIn(ctx, "see draft pictures");
    if (viewer === null || draftImageBatchActorId(viewer) !== this.key) {
      throw new ForbiddenError(
        `ItemOnboardingActor(${this.key}) signs draft pictures only for the viewer it is keyed by`,
      );
    }
    if (filter.onboardingIds.length > DRAFT_IMAGE_BATCH_MAX_IDS) {
      throw new ValidationError(
        `draftImageUrls takes at most ${DRAFT_IMAGE_BATCH_MAX_IDS} ids, got ${filter.onboardingIds.length}`,
      );
    }
    const ids = filter.onboardingIds.map((id) =>
      requireUuid(String(id), "onboardingId").toLowerCase(),
    );
    if (ids.length === 0) return [];
    const rows = await this.db
      .select({ id: itemOnboardings.id, key: files.key })
      .from(itemOnboardings)
      .innerJoin(
        files,
        eq(
          files.id,
          sql`coalesce(${itemOnboardings.imageId}, ${itemOnboardings.frontLabelImageId})`,
        ),
      )
      .where(
        and(
          inArray(itemOnboardings.id, [...new Set(ids)]),
          eq(itemOnboardings.userId, viewer),
          eq(files.uploadedBy, viewer),
          isNotNull(files.verifiedAt),
        ),
      );
    const window = stableReadWindow(new Date(), readUrlWindowSettings());
    const expiresAt = window.expiresAt.toISOString();
    const signed = new Map<string, ReadTarget>();
    for (const row of rows) {
      signed.set(row.id, {
        url: await this.#signImage(row.key, window),
        expiresAt,
      });
    }
    return ids.map((id) => signed.get(id) ?? null);
  }

  /* ---------------------------------------------------------------------- */
  /* X19 — the catalog correction loop                                        */
  /* ---------------------------------------------------------------------- */

  /**
   * The gate both correction calls share: this session exists and is the
   * caller's (`requireVisible` — absent, not forbidden, for anyone else), and
   * the item named is one **the caller created, through this session**. Both
   * halves are needed: the session's owner is the person who scanned, and the
   * item's `item_onboarding_id` is what ties a label photograph to the item
   * it is evidence about. A caller cannot point this session's photographs at
   * another item, nor another person's item at their own photographs.
   *
   * Reads the item table directly, as `#requireItemNotAnotherUsers` does —
   * §8.5 allows no synchronous `ItemOnboardingActor → ItemActor` edge, and a
   * read adds none (§1.2 governs writers).
   */
  async #requireCorrectable(
    ctx: Ctx,
    item: ItemRef,
  ): Promise<ItemOnboardingAggregate> {
    const aggregate = this.requireAggregate();
    await this.requireVisible(ctx, aggregate);
    if (!isItemType(item.type)) {
      throw new ValidationError(`"${String(item.type)}" is not an item type`);
    }
    const itemId = requireUuid(item.id, "item.id");
    const table = ITEM_TABLES[item.type];
    const [row] = await this.db
      .select({
        createdById: table.createdById,
        itemOnboardingId: table.itemOnboardingId,
      })
      .from(table)
      .where(eq(table.id, itemId));
    if (row === undefined || !isOwner(ctx, row.createdById)) {
      throw new ForbiddenError(
        `only the creator of ${item.type.toLowerCase()} ${itemId} may correct it`,
      );
    }
    if (row.itemOnboardingId !== this.key) {
      throw new ValidationError(
        `${item.type.toLowerCase()} ${itemId} was not created through ` +
          `onboarding ${this.key}, so its label photographs are not this ` +
          "item's to read",
      );
    }
    return aggregate;
  }

  /**
   * X19 "Re-read label": `start`'s extraction again, over the photographs
   * this session kept, for the item it created. Runs in this actor's turn for
   * `start`'s reason (§8.5: the person is waiting, and the blast radius is
   * this one onboarding id).
   *
   * **Stores nothing.** The session's `defaults` stay what the item was
   * created from; the answer goes back to the edit form, where every value is
   * a chip the creator taps and Save is the only write. A failed read (no
   * label kept, a photograph that holds no label, no provider) throws as
   * `start` does — `requireExtractableInput` and `requireLegibleLabel` are
   * the provider's — and leaves the row untouched, `CONFIRMED` included.
   */
  async rereadLabel(
    ctx: Ctx,
    input: RereadLabelInput,
  ): Promise<ItemLabelReading> {
    const aggregate = await this.#requireCorrectable(ctx, input.item);
    const { row } = aggregate;
    const result = await withinDeadline(
      this.#defaultsProvider(ctx, {
        itemType: input.item.type,
        frontLabelImageId: row.frontLabelImageId,
        backLabelImageId: row.backLabelImageId,
        barcode: row.barcode,
        barcodeType: row.barcodeType,
      }),
      this.#readDeadlineMs("rereadLabel"),
      "reading the label again",
    );
    return {
      defaults: JSON.stringify(result.defaults),
      brandName: result.brandName ?? null,
      confidence: result.confidence,
      model: result.model,
    };
  }

  /**
   * F-75: the fields the creator confirmed on the item's edit page, added to
   * the session's `confirmed_fields` so `Item.unconfirmedFields` (and Home's
   * "n to check") stop pointing at them. `#requireCorrectable`'s gate: the
   * session is the caller's and the item is the one it created. A set union,
   * so a repeat is a no-op and nothing is ever un-confirmed.
   */
  async confirmItemFields(
    ctx: Ctx,
    input: ConfirmItemFieldsInput,
  ): Promise<ItemOnboardingDto> {
    const { row } = await this.#requireCorrectable(ctx, input.item);
    const confirmedFields = confirmedFieldsOf([
      ...row.confirmedFields,
      ...confirmedFieldsOf(input.fields),
    ]);
    if (confirmedFields.length !== row.confirmedFields.length) {
      await this.tx(async (tx) => {
        await tx
          .update(itemOnboardings)
          .set({ confirmedFields, updatedAt: new Date() })
          .where(eq(itemOnboardings.id, this.key));
      });
      await this.reload();
    }
    return onboardingRowToDto(this.requireAggregate().row);
  }

  /**
   * X19 "Suggest details": the text-only pass (`../lib/item-suggestions.ts`)
   * over what the edit form holds now — the name as just corrected, the brand,
   * and the details already filled in, which are context and are never
   * re-suggested. Same gate as `rereadLabel`; stores nothing; may abstain.
   */
  async suggestDetails(
    ctx: Ctx,
    input: SuggestItemDetailsInput,
  ): Promise<ItemDetailSuggestions> {
    await this.#requireCorrectable(ctx, input.item);
    return await this.#suggest(ctx, input.item.type, input);
  }

  /**
   * X07 "Add to catalog": the same pass for a draft that is not an item yet
   * — an unmatched menu line, say. No item to be the creator of, so the gate
   * is the signed-in caller; the key is a draft id the client minted, and one
   * that already names an onboarding must be the caller's (answered as absent
   * otherwise, like every other read of a row here). Writes nothing — the
   * draft card's Add is `openDraft` then `confirm`, on the person's tap.
   */
  async suggestNewItem(
    ctx: Ctx,
    input: SuggestNewItemDetailsInput,
  ): Promise<ItemDetailSuggestions> {
    requireUuid(this.key, "draftId");
    if (ctx.viewerId === null) {
      throw new ForbiddenError("sign in to ask for details about a new item");
    }
    if (!isItemType(input.itemType)) {
      throw new ValidationError(`"${input.itemType}" is not an item type`);
    }
    // A draft with no name gives the model nothing to look up: refused before
    // a metered call, not answered with a guess about an empty string.
    if (typeof input.name !== "string" || input.name.trim() === "") {
      throw new ValidationError("a draft needs a name to suggest details for");
    }
    // An onboarding at the key is the caller's own draft — a To finish row,
    // an import, a saved draft (F-6) — and is asked about as the kind it was
    // opened as: another kind's details would not fit its form.
    const existing = this.aggregate;
    if (existing !== null) {
      await this.requireVisible(ctx, existing);
      if (existing.row.itemType !== input.itemType) {
        throw new ValidationError(
          `onboarding ${this.key} is a ${existing.row.itemType.toLowerCase()}, ` +
            `not a ${input.itemType.toLowerCase()}`,
        );
      }
    }
    return await this.#suggest(ctx, input.itemType, input);
  }

  /** The text-only call behind both, on the form's values as context. */
  async #suggest(
    ctx: Ctx,
    type: ItemType,
    input: {
      readonly name: string;
      readonly brandName?: string | null;
      readonly country?: string | null;
      readonly attributes?: Record<string, unknown> | null;
    },
  ): Promise<ItemDetailSuggestions> {
    const bagKey = ITEM_TYPE_SPECS[type].bag;
    // The form's values go into the prompt as context, so only what the form
    // could hold does: the type's own attributes, as scalars, each short. A
    // client cannot pad a metered call with arbitrary keys or prose.
    const declared = new Set<string>(itemAttributeKeys(type));
    const attributes: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input.attributes ?? {})) {
      if (!declared.has(key)) continue;
      if (typeof value === "string") {
        attributes[key] = value.slice(0, MAX_SUGGEST_CONTEXT_CHARS);
      } else if (typeof value === "number" || typeof value === "boolean") {
        attributes[key] = value;
      }
    }
    const clip = (value: string | null | undefined): string =>
      (value ?? "").trim().slice(0, MAX_SUGGEST_CONTEXT_CHARS);
    const country = clip(input.country);
    const known: Record<string, unknown> = {
      country: country === "" ? null : country,
      [bagKey]: attributes,
    };
    const brand = clip(input.brandName);
    const result = await this.#suggestionsProvider(ctx, {
      itemType: type,
      name: clip(input.name),
      brandName: brand === "" ? null : brand,
      known,
      wanted: emptySuggestibleFields(type, known),
    });
    return {
      abstained: result.abstained,
      note: result.note,
      defaults: JSON.stringify(result.defaults),
      model: result.model,
    };
  }

  /**
   * `system`; called by `OnboardingReprocessJobActor` (C4) to re-run an
   * extraction whose model or prompt has since improved.
   *
   * Idempotent on `input.idempotencyKey` (§8.4): the key is recorded in
   * `last_reprocess_result`, and a second call with the same key is a read.
   * `OnboardingReprocessJobActor` derives it from its own delivery
   * (`idempotencyKey(ctx, …, onboardingId)`) and passes it explicitly: this
   * method is reached through the typed client, which strips the caller's
   * `delivery` (`lib/delivery.ts`), so it has no delivery of its own to key
   * on. Without a key — an admin repairing a row by hand — every call runs.
   *
   * No `requireVerifiedFile` here, deliberately. This method accepts no file
   * id: it re-reads the two the row already holds, and `start` is the only
   * writer of those columns and now verifies them before writing. Re-checking
   * would also be checked against a `system` ctx, which bypasses the uploader
   * half and so proves nothing the write path did not already prove.
   */
  async reprocess(
    ctx: Ctx,
    input: Record<string, unknown> = {},
  ): Promise<ReprocessResult> {
    // The caller first: a real id and a made-up one answer an ordinary
    // caller the same `Forbidden`.
    const aggregate = this.requirePrivilegedAggregate(
      ctx,
      `only a system or admin caller may reprocess onboarding ${this.key}`,
    );

    const deliveryId =
      input.idempotencyKey === undefined
        ? randomUUID()
        : requireUuid(
            // eslint-disable-next-line @typescript-eslint/no-base-to-string -- a non-string stringifies to text requireUuid refuses, which is the ValidationError this caller should get
            String(input.idempotencyKey),
            "idempotencyKey",
          );
    const previous = aggregate.row.lastReprocessResult as {
      deliveryId?: unknown;
    } | null;
    if (previous?.deliveryId === deliveryId) {
      return {
        onboardingId: this.key,
        reprocessed: false,
        reason: "this outbox row has already been delivered",
      };
    }

    const dto = onboardingRowToDto(aggregate.row);
    const request: ItemDefaultsRequest = {
      itemType: dto.itemType,
      frontLabelImageId: aggregate.row.frontLabelImageId,
      backLabelImageId: aggregate.row.backLabelImageId,
      barcode: aggregate.row.barcode,
      barcodeType: aggregate.row.barcodeType,
    };

    let result: Awaited<ReturnType<ItemDefaultsProvider>>;
    try {
      result = await this.#defaultsProvider(ctx, request);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      await this.tx(async (tx) => {
        await tx
          .update(itemOnboardings)
          .set({
            lastReprocessResult: {
              deliveryId,
              status: "failed",
              reason,
              at: new Date().toISOString(),
              reprocessRequestedBy:
                typeof input.requestedBy === "string"
                  ? input.requestedBy
                  : "system",
            },
            updatedAt: new Date(),
          })
          .where(eq(itemOnboardings.id, this.key));
      });
      await this.reload();
      throw error;
    }

    // A re-read refreshes the proposal; it does not reopen a session that
    // has already ended in an item (`CONFIRMED`) or in an existing one
    // (`MATCHED`).
    // SV-B: a saved draft keeps its `NEEDS_DETAILS` through a re-read too.
    const closed =
      aggregate.row.status === "CONFIRMED" ||
      aggregate.row.status === "MATCHED" ||
      aggregate.row.status === "NEEDS_DETAILS" ||
      aggregate.row.status === "DISCARDED";
    // MC-whichone: a lookup already stored (and any answer the owner gave
    // to it, `[]` for "None of these") survives a re-read; an open session
    // without one gets one, a closed one is past asking.
    const stored = storedCandidatesOf(aggregate.row.defaults);
    let defaults: Record<string, unknown>;
    if (stored !== null) {
      const previous = aggregate.row.defaults as Record<string, unknown>;
      defaults = {
        ...result.defaults,
        [CATALOG_CANDIDATES_KEY]: previous[CATALOG_CANDIDATES_KEY],
        [DUPLICATE_CHECKED_KEY]: previous[DUPLICATE_CHECKED_KEY] === true,
        ...(REFUSED_ITEMS_KEY in previous
          ? { [REFUSED_ITEMS_KEY]: previous[REFUSED_ITEMS_KEY] }
          : {}),
      };
    } else if (closed) {
      defaults = result.defaults;
    } else {
      const found = await this.tx((tx) =>
        findCandidates(
          tx,
          result.defaults,
          result.detectedItemType,
          dto.itemType,
        ),
      );
      defaults =
        found === null
          ? result.defaults
          : withCandidates(
              result.defaults,
              await this.#rerank(
                ctx,
                aggregate.row.frontLabelImageId,
                result.defaults,
                result.brandName,
                found,
                this.#decisionBudgetMs(),
              ),
            );
    }
    await this.tx(async (tx) => {
      await tx
        .update(itemOnboardings)
        .set({
          status: closed ? aggregate.row.status : "COMPLETED",
          defaults,
          readFailure: null,
          rawDefaults: result.raw,
          aiModel: result.model,
          confidence: result.confidence,
          lastReprocessResult: {
            deliveryId,
            status: "updated",
            model: result.model,
            at: new Date().toISOString(),
          },
          updatedAt: new Date(),
        })
        .where(eq(itemOnboardings.id, this.key));
    });
    await this.reload();

    return {
      onboardingId: this.key,
      reprocessed: true,
      reason: `re-extracted with ${result.model}`,
    };
  }
}
