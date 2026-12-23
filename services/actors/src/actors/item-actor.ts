/**
 * `ItemActor` — B2 (migration plan §2.1, §3).
 *
 * > **`ItemActor(type:itemId)`** — `type ∈ wine | beer | spirit | coffee |
 * > sake | tea | generic`
 * > - Owns: the type's row in `wines | beers | spirits | coffees | sakes |
 * >   teas | generic_items`, `item_image`, `item_vectors`, `item_reviews`,
 * >   `item_brands`.
 *
 * **Seven physical tables, one actor class, one GraphQL interface.** The six
 * item tables plus the six-column polymorphic foreign key stop here: nothing
 * above this file — not `services/api`, not the frontend — knows that a wine and a
 * tea live in different tables (§9 defers consolidating them; `Item` is what
 * makes deferring safe).
 *
 * ## The key space has seven namespaces; `ItemType` has six
 *
 * `packages/contracts/src/items.ts` carries the long form of this. In short,
 * checked against the live database on 2026-09-09:
 *
 * - the `item_type` enum's values are exactly `WINE BEER SPIRIT COFFEE SAKE
 *   TEA`; `generic` is not among them;
 * - `generic_items.item_type` is a *`text`* column with its own check
 *   constraint over the six item types plus `ingredient` (sake and tea only
 *   since `20260928043100_generic_items_sake_tea_kinds`) — it categorises
 *   an ingredient, it does not select a table;
 * - none of `item_image`, `item_vectors`, `item_reviews`, `item_brands`,
 *   `cellar_items`, `item_favorites` or `tier_list_items` has a
 *   `generic_item_id` column, so a generic item has no images, no vector, no
 *   reviews, no brands, cannot be favourited and cannot sit in a cellar.
 *
 * So the `*Generic` methods below are the *only* ones a `generic:<id>` actor
 * answers, and every other method refuses that key. They are deliberately not
 * polymorphic with `get`/`create`/`update`: a generic item shares an actor
 * class with an item and shares nothing else.
 *
 * ## What runs inside a turn
 *
 * No `fetch`, no HTTP client, no AI SDK — `src/lib/no-external-calls.test.ts`
 * asserts that statically over this file's identifiers *and* its import list.
 * The two outbound calls this actor makes are the ones §8.5 sanctions for an
 * entity actor (`FileActor`, `EmbeddingActor`), both behind injected seams so
 * the no-sidecar harness can drive them — the shape `CellarActor` uses for
 * `EmbeddingActor` and `FileActor` uses for its binding.
 *
 * `regenerateVector` is the model-shaped one, and it is **outbox-driven**
 * (`system`), never request-driven, precisely so a multi-second embedding never
 * sits in the turn of an item a user is reading.
 */

import { randomUUID } from "node:crypto";
import type {
  ActorCategory,
  AddItemReviewInput,
  AttachItemImageInput,
  CreateGenericItemInput,
  CreateItemInput,
  Ctx,
  DeletedItemReview,
  DetachedItemImage,
  EmbedItemImagePayload,
  EmbedItemImageResult,
  GenerateItemImagePlaceholderPayload,
  GenerateItemImagePlaceholderResult,
  GenericItemDto,
  GenericItemKind,
  InternalItemActorInterface,
  ItemActorInterface,
  ItemBrandDto,
  ItemCardDto,
  ItemCardWithReviewDto,
  ItemCorrectionSource,
  ItemDto,
  ItemImageDto,
  ItemRef,
  ItemReviewDto,
  ItemScoreDto,
  ItemType,
  LinkItemBrandInput,
  Page,
  PageArgs,
  RegenerateVectorResult,
  ReplaceItemBrandInput,
  SeenAtDto,
  SeenAtInput,
  SetItemBarcodeInput,
  SharedAttributeValue,
  SharedItemDto,
  TakeBackCreatedResult,
  UnlinkedItemBrand,
  UpdateGenericItemInput,
  UpdateItemInput,
  UpdateItemReviewInput,
} from "@cellar-assistant/contracts";
import {
  ConflictError,
  canonicalBarcodeCode,
  ForbiddenError,
  genericItemActorId,
  ITEM_CARD_LIST_CAP,
  ITEM_TYPE_SPECS,
  ItemActorDescriptor,
  isGenericItemKind,
  itemActorId,
  itemAttributeEntries,
  NotFoundError,
  offsetPage,
  parseItemActorKey,
  requireItemAttributes,
  ValidationError,
} from "@cellar-assistant/contracts";
import {
  batchEntries,
  beers,
  brands as brandsTable,
  checkInTrash,
  coffees,
  drinkTonightSkips,
  genericItems,
  itemBrands,
  itemImage,
  itemImageVectors,
  itemOnboardings,
  itemReviews,
  itemVectors,
  jobs,
  sakes,
  spirits,
  teas,
  tierListHistory,
  wines,
} from "@cellar-assistant/db";
import { and, eq, inArray, type SQL, sql } from "@cellar-assistant/db/orm";
import {
  bypassesPolicy,
  canSeeItemImage,
  canShareItemImageAnonymously,
  isOwner,
} from "@cellar-assistant/policy";
import type { ActorId, DaprClient } from "@dapr/dapr";
import {
  EntityActorBase,
  isCanonicalUuid,
  type KeyShape,
} from "../lib/actor-base.ts";
import { assertNever } from "../lib/assert-never.ts";
import type { DbOrTx } from "../lib/db.ts";
import { actorDb } from "../lib/db.ts";
import {
  daprEmbedDocument,
  daprEmbedStoredImage,
  type EmbedDocument,
  type EmbedImage,
} from "../lib/embedding-client.ts";
import {
  daprPlaceholderOf,
  type PlaceholderOf,
} from "../lib/file-placeholder.ts";
import {
  daprFileReferentsChanged,
  daprVerifyFile,
  type FileReferentsChanged,
  requireVerifiedFile,
  type VerifyFile,
} from "../lib/file-verification.ts";
import {
  requireBatchRunner,
  requirePrivileged,
  requireSignedIn,
} from "../lib/guards.ts";
import { ARCS } from "../lib/item-arcs.ts";
import {
  anyItemRowToDto,
  attributeColumns,
  EMBEDDING_PROPERTIES,
  embeddingTextFor,
  embeddingTextKey,
  ITEM_TABLES,
  type ItemInsertOf,
  type ItemRow,
  itemInsertValues,
} from "../lib/item-bindings.ts";
import { enqueueOutbox } from "../lib/outbox.ts";
import { OUTBOX_TARGETS } from "../lib/outbox-targets.ts";
import { loadSeenAt } from "../lib/seen-at.ts";
import { isThumbHashPlaceholder } from "../lib/thumbhash-format.ts";
import { requireUuid } from "../lib/uuid.ts";
import {
  embeddingModel,
  halfvec,
  imageEmbeddingKey,
  imageSetKey,
  regenerateIfStale,
  type StoredVector,
  storedVector,
} from "../lib/vectors.ts";
import { friendIdsOf, friendshipsOf } from "../lib/visibility.ts";

/* -------------------------------------------------------------------------- */
/* Rows                                                                        */
/* -------------------------------------------------------------------------- */

type GenericItemRow = typeof genericItems.$inferSelect;

export type { ItemRow };

type ItemImageRow = typeof itemImage.$inferSelect;

/**
 * The one `item_image` an item's shared vector may take in: its newest
 * **public** photo, or none. Another user's private photo must not steer a
 * catalog vector every viewer's search ranks against, so a private image is
 * never eligible, however recent. `images` is newest first (`loadAggregate`).
 */
const vectorDisplayFileId = (images: readonly ItemImageRow[]): string | null =>
  images.find((image) => image.isPublic)?.fileId ?? null;
type ItemReviewRow = typeof itemReviews.$inferSelect;
type ItemBrandRow = typeof itemBrands.$inferSelect;

/**
 * §2.1: "computed from reviews in memory; replaces the `_aggregate` calls".
 * `average` is `null` with no reviews — not `0`, which reads as "everyone
 * hated it". Rounded to 2dp so a `float4` sum does not leak
 * `3.6666666666666665` into the API.
 */
const scoreOf = (reviews: readonly ItemReviewRow[]): ItemScoreDto => {
  const count = reviews.length;
  if (count === 0) return { average: null, count: 0 };
  const total = reviews.reduce((sum, row) => sum + Number(row.score), 0);
  return { average: Math.round((total / count) * 100) / 100, count };
};

/** A value that may cross on a share page: scalars only, dates as ISO. */
const sharedValue = (value: unknown): SharedAttributeValue => {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  return null;
};

export type ItemAggregate =
  | {
      readonly kind: "item";
      readonly ref: ItemRef;
      readonly row: ItemRow;
      /** Every row; `images()` filters by `canSeeItemImage` per viewer. */
      readonly images: readonly ItemImageRow[];
      readonly reviews: readonly ItemReviewRow[];
      readonly brands: readonly ItemBrandRow[];
      /** This item's `item_vectors` row: when it was written, and by what. */
      readonly vector: StoredVector | null;
    }
  | { readonly kind: "generic"; readonly row: GenericItemRow };

/* -------------------------------------------------------------------------- */
/* The polymorphic foreign key, in both directions                             */
/* -------------------------------------------------------------------------- */

/**
 * The four satellites this actor owns each carry the six-column item arc;
 * `../lib/item-arcs.ts` derives the `where`, the insert fragment and the
 * read-back from each table's own columns.
 */
const { itemBrands: BRANDS, itemImage: IMAGES, itemReviews: REVIEWS } = ARCS;
const VECTORS = ARCS.itemVectors;

/* -------------------------------------------------------------------------- */
/* Injected seams (§8.5: entity → FileActor / EmbeddingActor)                  */
/* -------------------------------------------------------------------------- */

/**
 * `FileActor.verify` — "verifies the object exists via `FileActor` before
 * writing" (§2.1 `attachImage`). Injected for the same reason `FileActor`
 * injects its binding: the no-Dapr harness has no sidecar.
 *
 * E2d moved the seam itself to `../lib/file-verification.ts` so
 * `MenuScanActor` could use the *same* one rather than a second copy — which
 * is how `derivedUuid` ended up with three. Re-exported because this module's
 * existing importers (and `item-actor.test.ts`) name it here.
 */
export type { VerifyFile };
export { daprVerifyFile };

/* -------------------------------------------------------------------------- */
/* Small helpers                                                               */
/* -------------------------------------------------------------------------- */

const iso = (value: Date | null): string =>
  (value ?? new Date(0)).toISOString();

/** `item_reviews`' "Score in allowed values" check, enforced before the insert. */
const ALLOWED_SCORES = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5] as const;

const requireScore = (score: number): number => {
  if (!(ALLOWED_SCORES as readonly number[]).includes(score)) {
    throw new ValidationError(
      `score must be one of ${ALLOWED_SCORES.join(", ")}, got ${score}`,
    );
  }
  return score;
};

/**
 * Which columns, per type, actually change the embedding.
 *
 * §2.1: "`regenerateVector` (system, via outbox; change detection on
 * embedding-relevant fields only — today every column update re-embeds)".
 * Today's `generate_*_vector` event triggers are declared `update: columns:
 * '*'`, so touching `barcode_code` costs a model call. `EMBEDDING_PROPERTIES`
 * (derived from each spec's `embedding` list in `../lib/item-bindings.ts`) is
 * what replaces that; anything not named there (`barcode_code`,
 * `item_onboarding_id`, `created_by_id`, the timestamps) is embedding-inert.
 */
export { embeddingTextFor };

/* -------------------------------------------------------------------------- */
/* Row → DTO                                                                   */
/* -------------------------------------------------------------------------- */

/** Derived from `ITEM_BINDINGS` — see `../lib/item-bindings.ts`. */
export const itemRowToDto = anyItemRowToDto;

const genericRowToDto = (row: GenericItemRow): GenericItemDto => {
  if (!isGenericItemKind(row.itemType)) {
    // The check constraint makes this unreachable; if it fires the constraint
    // and `GENERIC_ITEM_KINDS` have drifted apart.
    throw new ConflictError(
      `generic_items ${row.id} has item_type "${row.itemType}", which is not a GenericItemKind`,
    );
  }
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    subcategory: row.subcategory,
    kind: row.itemType,
    description: row.description,
    isSubstitutable: row.isSubstitutable ?? true,
    createdById: row.createdById,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
};

const imageRowToDto = (type: ItemType, row: ItemImageRow): ItemImageDto => ({
  id: row.id,
  itemId: IMAGES.refOf(row)?.id ?? "",
  itemType: type,
  fileId: row.fileId,
  userId: row.userId,
  isPublic: row.isPublic,
  placeholder: row.placeholder,
  createdAt: iso(row.createdAt),
  updatedAt: iso(row.updatedAt),
});

/** F-148: how long a deleted review can be put back with its `createdAt`. */
export const REVIEW_RESTORE_WINDOW_MS = 15 * 60 * 1000;

const reviewRowToDto = (type: ItemType, row: ItemReviewRow): ItemReviewDto => ({
  id: row.id,
  itemId: REVIEWS.refOf(row)?.id ?? "",
  itemType: type,
  userId: row.userId,
  score: Number(row.score),
  text: row.text === null ? null : JSON.stringify(row.text),
  createdAt: iso(row.createdAt),
  updatedAt: iso(row.updatedAt),
});

const brandRowToDto = (type: ItemType, row: ItemBrandRow): ItemBrandDto => ({
  id: row.id,
  itemId: BRANDS.refOf(row)?.id ?? "",
  itemType: type,
  brandId: row.brandId,
  isPrimary: row.isPrimary ?? false,
  createdAt: iso(row.createdAt),
});

/* -------------------------------------------------------------------------- */
/* The actor                                                                   */
/* -------------------------------------------------------------------------- */

/** The longest name an item may have. The client's `ITEM_NAME_MAX` matches. */
export const ITEM_NAME_MAX = 200;

/** The oldest vintage an item may have. The client's `EARLIEST_YEAR` matches. */
const EARLIEST_YEAR = 1700;

/** This year, or the next one where the day has already turned. */
const isPastYear = (year: number): boolean =>
  Number.isInteger(year) &&
  year >= EARLIEST_YEAR &&
  year <= new Date(Date.now() + 86_400_000).getUTCFullYear();

const isRealDate = (value: unknown): value is string => {
  const date = typeof value === "string" ? value.slice(0, 10) : "";
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(Date.parse(date)) &&
    new Date(date).toISOString().startsWith(date)
  );
};

/**
 * Refuses a name or an attribute its column cannot hold (RESILIENCE-5, -28).
 *
 * `confirm` reaches `create` through the outbox, so a value Postgres refuses
 * is refused after the person was told "Added". `confirm` calls this before
 * it enqueues, as it does `requireItemAttributes`.
 */
export const requireItemLimits = (
  type: ItemType,
  input: { readonly name?: string; readonly attributes?: unknown },
): void => {
  if (input.name !== undefined && input.name.trim().length > ITEM_NAME_MAX) {
    throw new ValidationError(
      `item name must be ${ITEM_NAME_MAX} characters or fewer`,
    );
  }
  const bag = (input.attributes ?? {}) as Readonly<Record<string, unknown>>;
  for (const [key, { kind }] of itemAttributeEntries(type)) {
    const value = bag[key];
    if (value === undefined || value === null || value === "") continue;
    const number = Number(value);
    if (kind === "date") {
      if (!isRealDate(value)) {
        throw new ValidationError(`${key} must be a date`);
      }
      if (!isPastYear(new Date(value).getUTCFullYear())) {
        throw new ValidationError(
          `${key} must be from ${EARLIEST_YEAR} to this year`,
        );
      }
    } else if (kind === "year") {
      if (!isPastYear(number)) {
        throw new ValidationError(
          `${key} must be a year from ${EARLIEST_YEAR} to this one`,
        );
      }
    } else if (kind === "integer") {
      if (!Number.isInteger(number) || number < 0 || number > 1000) {
        throw new ValidationError(
          `${key} must be a whole number from 0 to 1000`,
        );
      }
    } else if (kind === "decimal") {
      // Sake's decimals are all `numeric(4,2)`: rounded to 100, they overflow.
      const max = type === "SAKE" ? 99.99 : 100;
      const min = key === "alcoholContentPercentage" ? 0 : -max;
      if (!(number >= min && number <= max)) {
        throw new ValidationError(`${key} must be ${min} to ${max}`);
      }
    }
  }
};

export class ItemActor
  extends EntityActorBase<ItemAggregate>
  implements ItemActorInterface, InternalItemActorInterface
{
  static readonly category: ActorCategory = ItemActorDescriptor.category;
  /**
   * `<type>:<uuid>` or `generic:<uuid>` — all seven tables' ids are uuids —
   * and spelled exactly as `itemActorId` / `genericItemActorId` spell it. The
   * key that took the actor host down was `sake:not-a-uuid`: a valid prefix,
   * which `parseItemActorKey` accepts, around an id Postgres cannot cast. The
   * round-trip also refuses `SAKE:<uuid>`, which parses (the prefix is matched
   * case-blind) but would be a second activation for the same row.
   */
  static override readonly keyShape: KeyShape = (key) => {
    const parsed = parseItemActorKey(key);
    if (parsed === null) return false;
    if (parsed.kind === "generic") {
      return (
        isCanonicalUuid(parsed.id) && key === genericItemActorId(parsed.id)
      );
    }
    return isCanonicalUuid(parsed.ref.id) && key === itemActorId(parsed.ref);
  };

  readonly #verifyFile: VerifyFile;
  readonly #embed: EmbedDocument;
  readonly #embedImage: EmbedImage;
  readonly #placeholderOf: PlaceholderOf;
  /** perf-1202 C2: tells `FileActor` a public referent went away. */
  readonly #referentsChanged: FileReferentsChanged;
  /**
   * F-148 (H-102): the reviews this activation deleted in the last
   * {@link REVIEW_RESTORE_WINDOW_MS}, by id — who wrote each and when, so an
   * Undo of "Remove my rating" (`addReview` with the same `reviewId`, by the
   * same viewer) puts back the review it removed, `createdAt` and
   * `updatedAt` included (F-68: the rating's shown day is `updatedAt`, so
   * Undo must not stamp it today), and Recap does not count it as new. Nothing a caller sends can set a
   * `createdAt`: only a tombstone this actor wrote can, and only for its own
   * author. In memory on purpose — a restore after the activation is gone (or
   * the window has passed) is an ordinary new review, which is what every
   * Undo was before this.
   */
  readonly #removedReviews = new Map<
    string,
    {
      readonly userId: string;
      readonly createdAt: Date;
      readonly updatedAt: Date;
      readonly at: number;
    }
  >();

  constructor(
    daprClient: DaprClient,
    id: ActorId,
    db: DbOrTx = actorDb(),
    verifyFile: VerifyFile = daprVerifyFile,
    embed: EmbedDocument = daprEmbedDocument,
    embedImage: EmbedImage = daprEmbedStoredImage,
    placeholderOf: PlaceholderOf = daprPlaceholderOf,
    referentsChanged: FileReferentsChanged = daprFileReferentsChanged,
  ) {
    super(daprClient, id, db);
    this.#verifyFile = verifyFile;
    this.#embed = embed;
    this.#embedImage = embedImage;
    this.#placeholderOf = placeholderOf;
    this.#referentsChanged = referentsChanged;
  }

  protected async loadAggregate(id: string): Promise<ItemAggregate | null> {
    const key = parseItemActorKey(id);
    if (key === null) return null;

    if (key.kind === "generic") {
      const [row] = await this.db
        .select()
        .from(genericItems)
        .where(eq(genericItems.id, key.id));
      return row === undefined ? null : { kind: "generic", row };
    }

    const { ref } = key;
    const row = await this.#readItemRow(ref);
    if (row === null) return null;

    const [images, reviews, brands, vectors] = await Promise.all([
      this.db
        .select()
        .from(itemImage)
        .where(IMAGES.where(ref))
        .orderBy(sql`${itemImage.createdAt} desc, ${itemImage.id} desc`),
      this.db
        .select()
        .from(itemReviews)
        .where(REVIEWS.where(ref))
        .orderBy(sql`${itemReviews.createdAt} desc, ${itemReviews.id} desc`),
      this.db
        .select()
        .from(itemBrands)
        .where(BRANDS.where(ref))
        .orderBy(sql`${itemBrands.createdAt} desc, ${itemBrands.id} desc`),
      this.db
        .select({
          id: itemVectors.id,
          updatedAt: itemVectors.updatedAt,
          embeddingModel: itemVectors.embeddingModel,
          embeddingImages: itemVectors.embeddingImages,
          embeddingText: itemVectors.embeddingText,
        })
        .from(itemVectors)
        .where(VECTORS.where(ref))
        .orderBy(sql`${itemVectors.id} asc`),
    ]);

    return {
      kind: "item",
      ref,
      row,
      images,
      reviews,
      brands,
      vector: storedVector(vectors),
    };
  }

  async #readItemRow(ref: ItemRef): Promise<ItemRow | null> {
    const table = ITEM_TABLES[ref.type];
    const [row] = await this.db
      .select()
      .from(table)
      .where(eq(table.id, ref.id));
    return row ?? null;
  }

  /* ---------------------------------------------------------------------- */
  /* Key-space guards                                                        */
  /* ---------------------------------------------------------------------- */

  /** The aggregate as an item, or `ValidationError` on a `generic:` key. */
  #requireItem(): Extract<ItemAggregate, { kind: "item" }> {
    const aggregate = this.requireAggregate();
    if (aggregate.kind !== "item") {
      throw new ValidationError(
        `${this.key} is a generic item; use the *Generic methods (see ItemActor's module doc)`,
      );
    }
    return aggregate;
  }

  #requireGeneric(): Extract<ItemAggregate, { kind: "generic" }> {
    const aggregate = this.requireAggregate();
    if (aggregate.kind !== "generic") {
      throw new ValidationError(
        `${this.key} is an item, not a generic item; use get/create/update`,
      );
    }
    return aggregate;
  }

  /** The key this actor was addressed by, whether or not a row exists yet. */
  #key() {
    const key = parseItemActorKey(this.key);
    if (key === null) {
      throw new ValidationError(
        `"${this.key}" is not an ItemActor id: expected <type>:<uuid> with ` +
          "type in wine|beer|spirit|coffee|sake|tea|generic",
      );
    }
    return key;
  }

  #itemRef(): ItemRef {
    const key = this.#key();
    if (key.kind !== "item") {
      throw new ValidationError(
        `${this.key} is a generic-item key; use createGeneric`,
      );
    }
    return key.ref;
  }

  /* ---------------------------------------------------------------------- */
  /* Policy                                                                  */
  /* ---------------------------------------------------------------------- */

  // Reads are catalog data. §2.1 says "the item is public"; §1.6 says the
  // stranger case for catalog data is "any signed-in user", which is the rule
  // B3 settled for `BrandActor` and this follows: `requireSignedIn`
  // (`../lib/guards.ts`). Anonymous is refused — see the report.

  /** §2.1: `update` is "creator only; enrichment updates use `system`". */
  #requireCreator(ctx: Ctx, createdById: string | null, what: string): void {
    if (isOwner(ctx, createdById)) return;
    throw new ForbiddenError(`only the creator of ${this.key} may ${what}`);
  }

  /* ---------------------------------------------------------------------- */
  /* Reads                                                                   */
  /* ---------------------------------------------------------------------- */

  async get(ctx: Ctx): Promise<ItemDto> {
    const aggregate = this.#requireItem();
    requireSignedIn(ctx, "view an item");
    return itemRowToDto(aggregate.ref.type, aggregate.row);
  }

  /**
   * A list card's read in one turn instead of five (`ItemCardDto`). Every part
   * is the rows its own method would answer with, under the same rule:
   * signed-in for the lot, `canSeeItemImage` on the images (filtered *before*
   * the cap, so `totalCount` is what this viewer may see), `myReview` `null`
   * for a ctx that names nobody. Nothing here reads outside the aggregate.
   */
  async card(ctx: Ctx): Promise<ItemCardDto> {
    const aggregate = this.#requireItem();
    requireSignedIn(ctx, "view an item");
    const { type } = aggregate.ref;
    const viewerId = ctx.viewerId;
    const mine =
      viewerId === null
        ? undefined
        : aggregate.reviews.find((row) => row.userId === viewerId);
    const visibleImages = aggregate.images.filter((row) =>
      canSeeItemImage(ctx, row),
    );
    return {
      item: itemRowToDto(type, aggregate.row),
      score: scoreOf(aggregate.reviews),
      myReview: mine === undefined ? null : reviewRowToDto(type, mine),
      images: {
        nodes: visibleImages
          .slice(0, ITEM_CARD_LIST_CAP)
          .map((row) => imageRowToDto(type, row)),
        totalCount: visibleImages.length,
      },
      brands: {
        nodes: aggregate.brands
          .slice(0, ITEM_CARD_LIST_CAP)
          .map((row) => brandRowToDto(type, row)),
        totalCount: aggregate.brands.length,
      },
    };
  }

  /**
   * Already filtered by `canSeeItemImage` — public, or the viewer's own. The
   * page is over the filtered list, so `totalCount` is what this viewer can
   * see rather than what exists.
   */
  async images(ctx: Ctx, page: PageArgs): Promise<Page<ItemImageDto>> {
    const aggregate = this.#requireItem();
    requireSignedIn(ctx, "view item images");
    const visible = aggregate.images
      .filter((row) => canSeeItemImage(ctx, row))
      .map((row) => imageRowToDto(aggregate.ref.type, row));
    return offsetPage(visible, page);
  }

  /**
   * UI parity G15: one image by id, from the images this actor already holds,
   * under the same `canSeeItemImage` rule as `images` — `null` for an image
   * the viewer may not see and for an id that is not this item's, which are
   * deliberately the same answer.
   */
  async image(ctx: Ctx, imageId: string): Promise<ItemImageDto | null> {
    const aggregate = this.#requireItem();
    requireSignedIn(ctx, "view item images");
    const wanted = String(imageId).toLowerCase();
    const row = aggregate.images.find((image) => image.id === wanted);
    return row === undefined || !canSeeItemImage(ctx, row)
      ? null
      : imageRowToDto(aggregate.ref.type, row);
  }

  /** Reviews are readable by every signed-in viewer. */
  async reviews(ctx: Ctx, page: PageArgs): Promise<Page<ItemReviewDto>> {
    const aggregate = this.#requireItem();
    requireSignedIn(ctx, "view item reviews");
    return offsetPage(
      aggregate.reviews.map((row) => reviewRowToDto(aggregate.ref.type, row)),
      page,
    );
  }

  /** {@link scoreOf}, over every review this actor holds. */
  async score(ctx: Ctx): Promise<ItemScoreDto> {
    const aggregate = this.#requireItem();
    requireSignedIn(ctx, "view an item score");
    return scoreOf(aggregate.reviews);
  }

  /**
   * X09: {@link scoreOf} over the reviews of the viewer's friends — the item
   * page's taste header, "Friends".
   *
   * The friend set is read here, fresh, from the viewer's own `friends` rows
   * (either direction, as `friendshipsOf` matches: an acceptance is two rows
   * delivered by the outbox), never taken from the caller — `RankingsActor`'s
   * `FRIENDS` scope, applied to one item. `friends` belongs to another actor,
   * so it is not cached across turns (§1.3). The reviews are this actor's own
   * and already world-readable to a signed-in viewer (`reviews`), so the
   * answer reveals nothing a viewer could not page through; what the server
   * owns is *whose* reviews count.
   */
  async friendsScore(ctx: Ctx): Promise<ItemScoreDto> {
    const aggregate = this.#requireItem();
    requireSignedIn(ctx, "view an item score");
    return scoreOf(await this.#friendsNewestReviews(ctx, aggregate));
  }

  /**
   * F-154 (H-106): the reviews behind {@link friendsScore} — one per friend,
   * their newest, newest first — for the item page's Friends' ratings sheet.
   * The same friend set, read the same way (fresh, from the viewer's own
   * `friends` rows), so the sheet and the number beside it never disagree and
   * a non-friend's review never appears. The viewer's own is not in it.
   */
  async friendsReviews(ctx: Ctx, page: PageArgs): Promise<Page<ItemReviewDto>> {
    const aggregate = this.#requireItem();
    requireSignedIn(ctx, "view item reviews");
    const rows = await this.#friendsNewestReviews(ctx, aggregate);
    return offsetPage(
      rows.map((row) => reviewRowToDto(aggregate.ref.type, row)),
      page,
    );
  }

  async #friendsNewestReviews(
    ctx: Ctx,
    aggregate: Extract<ItemAggregate, { kind: "item" }>,
  ): Promise<ItemReviewRow[]> {
    const viewer = ctx.viewerId;
    if (viewer === null) return [];
    const friendIds = new Set(
      friendIdsOf(viewer, await friendshipsOf(this.db, viewer)),
    );
    // One review per friend: the newest, as `myReview` reads the viewer's own
    // (`item_reviews` has no one-per-user constraint; the cache is newest
    // first), so a friend who reviewed twice is not counted twice.
    const seen = new Set<string>();
    return aggregate.reviews.filter((row) => {
      if (!friendIds.has(row.userId) || seen.has(row.userId)) return false;
      seen.add(row.userId);
      return true;
    });
  }

  /**
   * L10 (wave C seenat): where this item was seen — on a scanned menu, in the
   * viewer's own log, or a friend's — as far as the viewer may see each place
   * and each log (`lib/seen-at.ts`, composing `canSeePlace` and
   * `canSeeCheckInDetails`). It reads the key, not the aggregate, on purpose:
   * a missing item answers `[]`, exactly as an item seen only at places or in
   * logs the viewer may not see, so the list is never an existence oracle (L6).
   */
  async seenAt(
    ctx: Ctx,
    input: SeenAtInput = {},
  ): Promise<readonly SeenAtDto[]> {
    requireSignedIn(ctx, "see where an item was seen");
    const parsed = parseItemActorKey(this.key);
    if (parsed === null || parsed.kind !== "item") return [];
    return loadSeenAt(this.db, ctx, parsed.ref, input);
  }

  /**
   * X17's public share page: the one read here an anonymous caller may make.
   * Items are catalog data — what makes this safe is the shape, a closed
   * whitelist (`SharedItemDto`): the name, the maker's name (START-20), the
   * type's spec attributes, the newest **public** photo and the everyone score. Not `createdById`, not the
   * barcode, not a review, and never a private upload, whoever asks — the
   * answer does not depend on `ctx` at all (`canShareAnonymously`).
   */
  async getShared(_ctx: Ctx): Promise<SharedItemDto> {
    const aggregate = this.#requireItem();
    const { type } = aggregate.ref;
    const dto = itemRowToDto(type, aggregate.row) as unknown as Record<
      string,
      unknown
    >;
    const attributes: Record<string, SharedAttributeValue> = {};
    for (const name of Object.keys(ITEM_TYPE_SPECS[type].attributes)) {
      attributes[name] = sharedValue(dto[name]);
    }
    const image = aggregate.images.find(canShareItemImageAnonymously) ?? null;
    const score = scoreOf(aggregate.reviews);
    return {
      id: aggregate.row.id,
      type,
      name: aggregate.row.name,
      maker: await this.#makerName(aggregate.brands),
      description: aggregate.row.description,
      country: aggregate.row.country,
      attributes,
      imageFileId: image?.fileId ?? null,
      imagePlaceholder: image?.placeholder ?? null,
      scoreAverage: score.average,
      scoreCount: score.count,
    };
  }

  /**
   * UI parity G7: the viewer's own newest review, from the rows this actor
   * already holds (it owns `item_reviews`, so they are cached legitimately).
   * `item_reviews` has no one-per-user constraint, so "newest" is the rule;
   * the cache is newest-first. Anonymous is refused by the same sign-in check
   * as every other read here, so this is no wider than `reviews`; a `system`
   * ctx passes that check but names nobody, and gets `null`.
   */
  async myReview(ctx: Ctx): Promise<ItemReviewDto | null> {
    const aggregate = this.#requireItem();
    requireSignedIn(ctx, "view your review");
    const viewerId = ctx.viewerId;
    if (viewerId === null) return null;
    const mine = aggregate.reviews.find((row) => row.userId === viewerId);
    return mine === undefined ? null : reviewRowToDto(aggregate.ref.type, mine);
  }

  /**
   * X23: `userId`'s newest review, or `null` — the owner's verdict beside an
   * entry on their tier list. The same rows `reviews` pages through for any
   * signed-in viewer, so nothing is visible here that was not already.
   */
  async reviewBy(ctx: Ctx, userId: string): Promise<ItemReviewDto | null> {
    const aggregate = this.#requireItem();
    requireSignedIn(ctx, "view an item review");
    const wanted = requireUuid(userId, "userId");
    const row = aggregate.reviews.find((review) => review.userId === wanted);
    return row === undefined ? null : reviewRowToDto(aggregate.ref.type, row);
  }

  /** perf-1202 (B5): {@link card} and {@link reviewBy} in one turn. */
  async cardWithReviewBy(
    ctx: Ctx,
    userId: string,
  ): Promise<ItemCardWithReviewDto> {
    const review = await this.reviewBy(ctx, userId);
    return { card: await this.card(ctx), review };
  }

  async brands(ctx: Ctx, page: PageArgs): Promise<Page<ItemBrandDto>> {
    const aggregate = this.#requireItem();
    requireSignedIn(ctx, "view item brands");
    return offsetPage(
      aggregate.brands.map((row) => brandRowToDto(aggregate.ref.type, row)),
      page,
    );
  }

  /* ---------------------------------------------------------------------- */
  /* The item row                                                            */
  /* ---------------------------------------------------------------------- */

  /**
   * Undo of a drink a batch made (contract doc, D10). It is deleted only
   * while nobody has used it: nothing names it, and nobody has edited it
   * since it was made (`#updateRow` is the one writer of the row, always a
   * person's change).
   *
   * The row is locked first. A foreign key's insert takes a share of that
   * lock, so a bottle or a log being added now either is seen here or finds
   * the drink gone. Its vector, brand links and flavour profile are its own
   * and go with it, and so does the one photo the batch gave it (`imageId`).
   * Follow-ups still queued find nothing and stop quietly.
   */
  async takeBackCreated(
    ctx: Ctx,
    input: { readonly actorUserId: string; readonly imageId?: string | null },
  ): Promise<TakeBackCreatedResult> {
    requireBatchRunner(ctx, input.actorUserId, "takeBackCreated");
    const ref = this.#itemRef();
    // Fresh: a review or a photo written since moves nothing in this copy
    // unless this activation wrote it.
    await this.reload();
    if (this.aggregate === null) return { outcome: "gone" };
    if (this.#requireItem().row.createdById !== input.actorUserId) {
      return { outcome: "kept" };
    }
    const photo =
      this.aggregate.kind === "item" && input.imageId != null
        ? this.aggregate.images.find(
            ({ id, userId }) =>
              id === input.imageId && userId === input.actorUserId,
          )
        : undefined;
    const outcome = await this.tx(async (tx) => {
      const table = ITEM_TABLES[ref.type];
      const [row] = await tx
        .select({
          edited: sql<boolean>`${table.updatedAt} is distinct from ${table.createdAt}`,
        })
        .from(table)
        .where(eq(table.id, ref.id))
        .for("update");
      if (row === undefined) return "gone" as const;
      if (
        row.edited ||
        (await isItemNamed(tx, ref, input.actorUserId, photo?.id ?? null))
      ) {
        return "kept" as const;
      }
      if (photo !== undefined) {
        await tx.delete(itemImage).where(eq(itemImage.id, photo.id));
        // As `detachImage` does: a stranger may no longer read the file.
        await enqueueOutbox(
          tx,
          OUTBOX_TARGETS["FileActor.referentsChanged"],
          { targetId: photo.fileId },
          { attributeTo: ctx },
        );
      }
      await tx.delete(itemVectors).where(VECTORS.where(ref));
      await tx.delete(itemBrands).where(BRANDS.where(ref));
      // One arm per table, as in `create`: the single-writer scan.
      switch (ref.type) {
        case "WINE":
          await tx.delete(wines).where(eq(wines.id, ref.id));
          break;
        case "BEER":
          await tx.delete(beers).where(eq(beers.id, ref.id));
          break;
        case "SPIRIT":
          await tx.delete(spirits).where(eq(spirits.id, ref.id));
          break;
        case "COFFEE":
          await tx.delete(coffees).where(eq(coffees.id, ref.id));
          break;
        case "SAKE":
          await tx.delete(sakes).where(eq(sakes.id, ref.id));
          break;
        case "TEA":
          await tx.delete(teas).where(eq(teas.id, ref.id));
          break;
        default:
          assertNever(ref.type, "item type");
      }
      return "removed" as const;
    });
    if (outcome !== "kept") this.setAggregate(null);
    if (outcome === "removed" && photo !== undefined) {
      await this.#referentsChanged(ctx, photo.fileId);
    }
    return { outcome };
  }

  /**
   * Called by `ItemOnboardingActor.confirm` and `RecipePhotoJobActor` (§2.1).
   * The caller mints the id and addresses `ItemActor(type:id)` before any row
   * exists — the provisional-id pattern every entity `create` uses.
   *
   * **Idempotent on `this.key`** (§8.4): a re-delivered `confirm` addresses the
   * same actor id and gets the existing row back rather than a second item.
   */
  async create(ctx: Ctx, input: CreateItemInput): Promise<ItemDto> {
    const ref = this.#itemRef();
    requireSignedIn(ctx, "create an item");
    const delayMs = input.followUpDelayMs ?? undefined;
    if (delayMs !== undefined) {
      requireBatchRunner(
        ctx,
        input.createdById ?? "",
        "create with followUpDelayMs",
      );
    }
    if (this.aggregate !== null) {
      const existing = this.#requireItem();
      return itemRowToDto(existing.ref.type, existing.row);
    }

    const createdById = bypassesPolicy(ctx)
      ? (input.createdById ?? ctx.viewerId)
      : ctx.viewerId;
    if (createdById === null || createdById === undefined) {
      throw new ValidationError(
        "create needs a creator: sign in, or pass `createdById` on a system call",
      );
    }

    const name = input.name.trim();
    if (name.length === 0) {
      throw new ValidationError("item name must not be blank");
    }

    requireItemAttributes(ref.type, {
      ...input,
      description: input.description,
    });
    // A delivery's name was accepted where it was enqueued: refused here it
    // would dead-letter, and the item would silently never appear.
    requireItemLimits(ref.type, {
      ...(bypassesPolicy(ctx) ? {} : { name }),
      attributes: input[ITEM_TYPE_SPECS[ref.type].bag as keyof CreateItemInput],
    });
    const row = { id: ref.id, name, createdById };
    const values = <T extends ItemType>(type: T): ItemInsertOf<T> =>
      itemInsertValues(type, input, row);

    await this.tx(async (tx) => {
      // One arm per table, each naming it: the single-writer scan resolves a
      // write only when its table is a named import (`../lib/item-bindings.ts`).
      switch (ref.type) {
        case "WINE":
          await tx
            .insert(wines)
            .values(values("WINE"))
            .onConflictDoNothing({ target: wines.id });
          break;
        case "BEER":
          await tx
            .insert(beers)
            .values(values("BEER"))
            .onConflictDoNothing({ target: beers.id });
          break;
        case "SPIRIT":
          await tx
            .insert(spirits)
            .values(values("SPIRIT"))
            .onConflictDoNothing({ target: spirits.id });
          break;
        case "COFFEE":
          await tx
            .insert(coffees)
            .values(values("COFFEE"))
            .onConflictDoNothing({ target: coffees.id });
          break;
        case "SAKE":
          await tx
            .insert(sakes)
            .values(values("SAKE"))
            .onConflictDoNothing({ target: sakes.id });
          break;
        case "TEA":
          await tx
            .insert(teas)
            .values(values("TEA"))
            .onConflictDoNothing({ target: teas.id });
          break;
        default:
          // A type with no arm would insert nothing and still enqueue
          // `regenerateVector` below; make forgetting one a compile error.
          assertNever(ref.type, "item type");
      }
      // §1.4: the domain write and the follow-up commit together. A new item
      // has no vector, so this is unconditional — unlike `update`.
      await enqueueOutbox(
        tx,
        OUTBOX_TARGETS["ItemActor.regenerateVector"],
        {
          targetId: this.key,
          payload: { reason: "create", itemType: ref.type, itemId: ref.id },
          delayMs,
        },
        { attributeTo: ctx },
      );
      await enqueueOutbox(
        tx,
        OUTBOX_TARGETS["FlavourProfileActor.compute"],
        { targetId: this.key, payload: { reason: "create" }, delayMs },
        { attributeTo: ctx },
      );
    });

    await this.reload();
    const created = this.#requireItem();
    return itemRowToDto(created.ref.type, created.row);
  }

  /** Creator only; enrichment updates arrive as `system` (§2.1). */
  async update(ctx: Ctx, input: UpdateItemInput): Promise<ItemDto> {
    const aggregate = this.#requireItem();
    this.#requireCreator(ctx, aggregate.row.createdById, "update it");

    requireItemLimits(aggregate.ref.type, {
      // An older, longer name sent back unchanged is not this edit's fault.
      ...(input.name === undefined || input.name === aggregate.row.name
        ? {}
        : { name: input.name }),
      attributes:
        input[ITEM_TYPE_SPECS[aggregate.ref.type].bag as keyof UpdateItemInput],
    });
    const patch = this.#updateValues(aggregate.ref.type, input);
    if (Object.keys(patch).length === 0) {
      return itemRowToDto(aggregate.ref.type, aggregate.row);
    }

    const before = aggregate.row as Record<string, unknown>;
    const relevant = EMBEDDING_PROPERTIES[aggregate.ref.type];
    const embeddingChanged = Object.entries(patch).some(
      ([field, value]) =>
        relevant.includes(field) && String(value) !== String(before[field]),
    );

    await this.tx(async (tx) => {
      await this.#updateRow(tx, aggregate.ref, patch);
      if (embeddingChanged) {
        await enqueueOutbox(
          tx,
          OUTBOX_TARGETS["ItemActor.regenerateVector"],
          {
            targetId: this.key,
            payload: {
              reason: "update",
              itemType: aggregate.ref.type,
              itemId: aggregate.ref.id,
            },
          },
          { attributeTo: ctx },
        );
      }
    });

    await this.reload();
    const updated = this.#requireItem();
    return itemRowToDto(updated.ref.type, updated.row);
  }

  /**
   * The item half of `BarcodeActor.linkItem`, delivered by the outbox (§1.7).
   * `system`/`admin` only: a user links a barcode by calling `BarcodeActor`,
   * which owns `barcodes` and is the only thing that may decide a code is
   * legitimate. Idempotent — setting the code it already has writes nothing.
   */
  async setBarcode(ctx: Ctx, input: SetItemBarcodeInput): Promise<ItemDto> {
    const aggregate = this.#requireItem();
    requirePrivileged(
      ctx,
      `only a system or admin caller may set the barcode of ${this.key}`,
    );
    // Canonical, like every `barcode_code`: `BarcodeActor.linkItem` already
    // sends its canonical key, but an outbox row enqueued before
    // `20260928185314_canonical_barcode_codes` may still carry the old
    // spelling, whose `barcodes` row that migration merged away.
    const code = input.code === null ? null : canonicalBarcodeCode(input.code);

    if (aggregate.row.barcodeCode === code) {
      return itemRowToDto(aggregate.ref.type, aggregate.row);
    }

    try {
      await this.tx(async (tx) => {
        // Deliberately no outbox row: `barcode_code` is not in
        // EMBEDDING_FIELDS, so this is the one item write that never costs a
        // model call — the point of §2.1's "change detection on
        // embedding-relevant fields".
        await this.#updateRow(tx, aggregate.ref, { barcodeCode: code });
      });
    } catch (error) {
      const pg = pgErrorOf(error);
      if (pg?.code === "23503") {
        // `<table>_barcode_code_barcodes_code_fkey`. `BarcodeActor.ensure`
        // runs before `linkItem` enqueues this, so seeing it means the two
        // have drifted — a `ConflictError` is retried by the outbox, which is
        // the right behaviour if the barcode row is merely late.
        throw new ConflictError(
          `barcode ${String(code)} has no row yet; BarcodeActor.ensure must run first`,
        );
      }
      throw error;
    }

    await this.reload();
    const updated = this.#requireItem();
    return itemRowToDto(updated.ref.type, updated.row);
  }

  /* ---------------------------------------------------------------------- */
  /* Images                                                                  */
  /* ---------------------------------------------------------------------- */

  /**
   * Any signed-in viewer may add an image (today's `item_image` insert
   * permission is `check: {}` with `user_id` set from the session, and this
   * preserves it). The file must exist **and be verified** first — that is
   * `FileActor.verify`'s whole job, and calling it here is §8.5's sanctioned
   * entity → `FileActor` edge.
   */
  async attachImage(
    ctx: Ctx,
    input: AttachItemImageInput,
  ): Promise<ItemImageDto> {
    const aggregate = this.#requireItem();
    requireSignedIn(ctx, "attach an item image");

    const userId = ctx.viewerId;
    if (userId === null) {
      throw new ValidationError(
        "attachImage needs a viewer to attribute the upload to",
      );
    }
    const fileId = requireUuid(input.fileId, "fileId");
    const imageId = requireUuid(input.imageId ?? randomUUID(), "imageId");

    const existing = aggregate.images.find((row) => row.id === imageId);
    if (existing !== undefined) {
      return imageRowToDto(aggregate.ref.type, existing);
    }

    await requireVerifiedFile(this.#verifyFile, ctx, fileId, "an item image");
    const delayMs = input.followUpDelayMs ?? undefined;

    await this.tx(async (tx) => {
      const displayBefore = await this.#vectorDisplayFileIdIn(
        tx,
        aggregate.ref,
      );
      await tx
        .insert(itemImage)
        .values({
          id: imageId,
          userId,
          fileId,
          isPublic: input.isPublic ?? true,
          placeholder: input.placeholder ?? null,
          ...IMAGES.values(aggregate.ref),
        })
        .onConflictDoNothing({ target: itemImage.id });
      // A public photo is the newest, so it becomes the vector's photo; a
      // private one leaves the eligible set as it was (`vectorDisplayFileId`).
      const displayAfter = await this.#vectorDisplayFileIdIn(tx, aggregate.ref);
      if (displayAfter !== displayBefore) {
        await this.#enqueueImageRegenerate(tx, ctx, aggregate.ref, delayMs);
      }
      await this.#enqueueImageEmbed(tx, ctx, imageId, delayMs);
      // Its blurred stand-in, off the request path: a download and a resize
      // are not worth making the upload wait for, and a photo `sharp` cannot
      // read must not fail the attach.
      if (!isThumbHashPlaceholder(input.placeholder)) {
        await enqueueOutbox(
          tx,
          OUTBOX_TARGETS["ItemActor.generatePlaceholder"],
          { targetId: this.key, payload: { imageId }, delayMs },
          { attributeTo: ctx },
        );
      }
    });

    await this.reload();
    const reloaded = this.#requireItem();
    const row = reloaded.images.find((image) => image.id === imageId);
    if (row === undefined) {
      throw new ConflictError(`item image ${imageId} was not written`);
    }
    return imageRowToDto(reloaded.ref.type, row);
  }

  /** Uploader only (today's `item_image` delete filter), or admin/system. */
  async detachImage(ctx: Ctx, imageId: string): Promise<DetachedItemImage> {
    imageId = requireUuid(imageId, "imageId");
    const aggregate = this.#requireItem();
    const row = aggregate.images.find((image) => image.id === imageId);
    if (row === undefined) {
      throw new NotFoundError(`item image ${imageId} is not on ${this.key}`);
    }
    if (!isOwner(ctx, row.userId)) {
      throw new ForbiddenError(`item image ${imageId} is not yours`);
    }

    await this.tx(async (tx) => {
      const displayBefore = await this.#vectorDisplayFileIdIn(
        tx,
        aggregate.ref,
      );
      await tx.delete(itemImage).where(eq(itemImage.id, imageId));
      // perf-1202 F-5: the durable half of the revoke below, in the same
      // transaction as the delete, so a process that dies after the commit
      // still reaches FileActor through the outbox.
      if (row.isPublic) {
        await enqueueOutbox(
          tx,
          OUTBOX_TARGETS["FileActor.referentsChanged"],
          { targetId: row.fileId },
          { attributeTo: ctx },
        );
      }
      const displayAfter = await this.#vectorDisplayFileIdIn(tx, aggregate.ref);
      if (displayAfter !== displayBefore) {
        await this.#enqueueImageRegenerate(tx, ctx, aggregate.ref);
      }
    });
    // perf-1202 C2: a public image was a reason a stranger could read the
    // file, and `FileActor` holds that reason once found. Awaited, so the
    // detach does not return while the file is still readable to them. A
    // private image was never such a reason, so there is nothing to drop.
    // F-5: told before the reload, so a reload that fails cannot skip it.
    try {
      if (row.isPublic) await this.#referentsChanged(ctx, row.fileId);
    } finally {
      await this.reload();
    }
    return { id: imageId };
  }

  /**
   * When the configured embedding takes images, an item's newest **public**
   * image is one of its vector's inputs (`#embeddingImageIds`), so an attach
   * or detach that changes which photo that is must re-embed — in the same
   * transaction, like `update`'s enqueue. The callers compare
   * `#vectorDisplayFileIdIn` before and after the write and skip the enqueue
   * when it is unchanged: a private photo attached, a private or older public one
   * detached. (A redundant delivery would still only cost `regenerateVector`
   * a `SELECT` — its identity check finds `embedding_images` unchanged.)
   * With a text-only model (or none) images are not inputs, and nothing is
   * enqueued.
   *
   * `is_public` is fixed at attach: no actor method, mutation or client
   * control changes it afterwards, so attach and detach are the only two
   * transitions that can move the eligible set.
   */
  /**
   * {@link vectorDisplayFileId} as the transaction sees it — read inside the
   * attach/detach transaction, before and after the write, in
   * `loadAggregate`'s order, so the comparison is against exactly what the
   * next `regenerateVector` will load.
   */
  async #vectorDisplayFileIdIn(
    tx: DbOrTx,
    ref: ItemRef,
  ): Promise<string | null> {
    const images = await tx
      .select()
      .from(itemImage)
      .where(and(IMAGES.where(ref), eq(itemImage.isPublic, true)))
      .orderBy(sql`${itemImage.createdAt} desc, ${itemImage.id} desc`)
      .limit(1);
    return vectorDisplayFileId(images);
  }

  /**
   * N08: the item's brands are part of its embedded text, so linking,
   * unlinking or re-ranking one re-embeds it — in the same transaction as the
   * link, like `update`'s enqueue. Nothing else would: no item column
   * changed. `regenerateVector` compares the text key, so a redelivery, or a
   * link that leaves the text as it was, costs a `SELECT` and no model call.
   *
   * It also covers onboarding: `ItemOnboardingActor.confirm` enqueues
   * `create` (whose own `regenerateVector` runs before any brand exists) and
   * then `linkBrand`, so the item's vector is embedded a second time, with
   * its brand.
   *
   * A delivery that is held back (a batch's `create`, B8) will read the brand
   * when it comes, so it does for both. One more now would put the model
   * call ahead of the batch's next page after all.
   */
  async #enqueueBrandRegenerate(
    tx: DbOrTx,
    ctx: Ctx,
    ref: ItemRef,
  ): Promise<void> {
    if (await this.#regenerateHeld(tx)) return;
    await enqueueOutbox(
      tx,
      OUTBOX_TARGETS["ItemActor.regenerateVector"],
      {
        targetId: this.key,
        payload: { reason: "brand", itemType: ref.type, itemId: ref.id },
      },
      { attributeTo: ctx },
    );
  }

  /** Whether one is held back already, which will read what is there then. */
  async #regenerateHeld(tx: DbOrTx): Promise<boolean> {
    const { rows: held } = await tx.execute<{ readonly id: string }>(sql`
      select id from public.outbox
      where target_actor = 'ItemActor' and target_id = ${this.key}
        and method = 'regenerateVector' and status = 'pending'
        and run_after > now()
      limit 1
    `);
    return held.length > 0;
  }

  async #enqueueImageRegenerate(
    tx: DbOrTx,
    ctx: Ctx,
    ref: ItemRef,
    delayMs?: number,
  ): Promise<void> {
    if (embeddingModel()?.acceptsImages !== true) return;
    if (await this.#regenerateHeld(tx)) return;
    await enqueueOutbox(
      tx,
      OUTBOX_TARGETS["ItemActor.regenerateVector"],
      {
        targetId: this.key,
        payload: { reason: "image", itemType: ref.type, itemId: ref.id },
        delayMs,
      },
      { attributeTo: ctx },
    );
  }

  /**
   * G32: the attached image's own vector, for image search — in the same
   * transaction as the insert, like the item-vector enqueue above. Only when
   * the configured embedding can take an image alone (`imageEmbeddingKey`);
   * with a text-only model there is nothing such a vector could be compared
   * with, and the re-embed job backfills it if the model changes.
   */
  async #enqueueImageEmbed(
    tx: DbOrTx,
    ctx: Ctx,
    imageId: string,
    delayMs?: number,
  ): Promise<void> {
    if (imageEmbeddingKey(embeddingModel()) === null) return;
    await enqueueOutbox(
      tx,
      OUTBOX_TARGETS["ItemActor.embedImage"],
      { targetId: this.key, payload: { imageId }, delayMs },
      { attributeTo: ctx },
    );
  }

  /**
   * G32 — `system`, via the outbox (attach) or the vector re-embed job (the
   * backfill and model changes). Embeds one of this item's images alone into
   * `item_image_vectors`.
   *
   * **Idempotent without an idempotency key**, like `regenerateVector`: a row
   * already made by the configured image embedding skips before any model
   * call, so a redelivery costs a `SELECT`. The upsert is on the image's own
   * primary key, so two deliveries that both found nothing overwrite rather
   * than collide. An image detached in between is not an error — there is
   * nothing left to index, and the cascade has already removed any vector.
   */
  async embedImage(
    ctx: Ctx,
    payload: EmbedItemImagePayload,
  ): Promise<EmbedItemImageResult> {
    requirePrivileged(
      ctx,
      `only a system or admin caller may embed an image of ${this.key}`,
    );
    const imageId = requireUuid(payload?.imageId, "imageId");
    // Taken back since, with its photo (`takeBackCreated`).
    if (this.aggregate === null) {
      return { imageId, skipped: true, reason: "the item is gone" };
    }
    const aggregate = this.#requireItem();
    const image = aggregate.images.find((row) => row.id === imageId);
    if (image === undefined) {
      return { imageId, skipped: true, reason: "image is not on this item" };
    }
    const model = imageEmbeddingKey(embeddingModel());
    if (model === null) {
      return {
        imageId,
        skipped: true,
        reason: "the configured embedding cannot take an image",
      };
    }
    const [existing] = await this.db
      .select({ embeddingModel: itemImageVectors.embeddingModel })
      .from(itemImageVectors)
      .where(eq(itemImageVectors.itemImageId, imageId));
    if (existing?.embeddingModel === model) {
      return { imageId, skipped: true, reason: "vector is fresh" };
    }

    const embedded = await this.#embedImage(ctx, {
      fileId: image.fileId,
      purpose: "document",
    });
    // What `EmbeddingActor` says made the vector — the process that ran the
    // model — falling back to ours only if it did not say.
    const identity = {
      vector: halfvec(embedded.vector),
      embeddingModel: embedded.model ?? model,
      updatedAt: sql`now()`,
    };
    await this.tx(async (tx) => {
      await tx
        .insert(itemImageVectors)
        .values({ itemImageId: imageId, ...identity })
        .onConflictDoUpdate({
          target: itemImageVectors.itemImageId,
          set: identity,
        });
    });
    return {
      imageId,
      skipped: false,
      reason: existing === undefined ? "first vector" : "embedding changed",
    };
  }

  /**
   * `system`, via the outbox (attach, or the operator's
   * `backfill-placeholders`). Writes one image's ThumbHash
   * (`../lib/image-placeholder.ts`) into `item_image.placeholder`, replacing
   * nothing or a legacy plaiceholder data URL.
   *
   * The bytes are read and encoded by `FileActor.placeholder`, which owns the
   * object, so this turn makes no outbound call (§8.5). Idempotent: an image
   * that already has a ThumbHash skips before that call, so a redelivery
   * costs nothing. A read that fails throws, so the outbox retries it; bytes
   * the encoder cannot decode come back as `null` and are not retried, since a
   * retry would read the same bytes — the image keeps whatever it had, and the
   * client shows its tint until the photo arrives.
   */
  async generatePlaceholder(
    ctx: Ctx,
    payload: GenerateItemImagePlaceholderPayload,
  ): Promise<GenerateItemImagePlaceholderResult> {
    requirePrivileged(
      ctx,
      `only a system or admin caller may generate a placeholder for ${this.key}`,
    );
    const imageId = requireUuid(payload?.imageId, "imageId");
    if (this.aggregate === null) {
      return { imageId, skipped: true, reason: "the item is gone" };
    }
    const aggregate = this.#requireItem();
    const image = aggregate.images.find((row) => row.id === imageId);
    if (image === undefined) {
      return { imageId, skipped: true, reason: "image is not on this item" };
    }
    if (isThumbHashPlaceholder(image.placeholder)) {
      return { imageId, skipped: true, reason: "placeholder is fresh" };
    }

    const encoded = await this.#placeholderOf(ctx, image.fileId);
    const placeholder = encoded.placeholder;
    if (placeholder === null) {
      return { imageId, skipped: true, reason: encoded.reason };
    }

    await this.tx(async (tx) => {
      await tx
        .update(itemImage)
        .set({ placeholder })
        .where(eq(itemImage.id, imageId));
    });
    await this.reload();
    return {
      imageId,
      skipped: false,
      reason:
        image.placeholder === null ? "first placeholder" : "legacy replaced",
    };
  }

  /* ---------------------------------------------------------------------- */
  /* Reviews                                                                 */
  /* ---------------------------------------------------------------------- */

  /** Any signed-in viewer, one row per call. Idempotent on `reviewId` (§8.4). */
  async addReview(ctx: Ctx, input: AddItemReviewInput): Promise<ItemReviewDto> {
    const aggregate = this.#requireItem();
    requireSignedIn(ctx, "review an item");
    const userId = ctx.viewerId;
    if (userId === null) {
      throw new ValidationError("addReview needs a viewer to attribute it to");
    }

    const reviewId = requireUuid(input.reviewId ?? randomUUID(), "reviewId");
    const existing = aggregate.reviews.find((row) => row.id === reviewId);
    if (existing !== undefined) {
      return reviewRowToDto(aggregate.ref.type, existing);
    }

    const score = requireScore(input.score);
    const restored = this.#takeRemovedReview(reviewId, userId);
    await this.tx(async (tx) => {
      await tx
        .insert(itemReviews)
        .values({
          id: reviewId,
          userId,
          score,
          text: parseReviewText(input.text),
          ...(restored === null
            ? {}
            : {
                createdAt: restored.createdAt,
                updatedAt: restored.updatedAt,
              }),
          ...REVIEWS.values(aggregate.ref),
        })
        .onConflictDoNothing({ target: itemReviews.id });
    });

    await this.reload();
    const reloaded = this.#requireItem();
    const row = reloaded.reviews.find((review) => review.id === reviewId);
    if (row === undefined) {
      throw new ConflictError(`item review ${reviewId} was not written`);
    }
    return reviewRowToDto(reloaded.ref.type, row);
  }

  /** Author only (today's `item_reviews` update filter), or admin/system. */
  async updateReview(
    ctx: Ctx,
    reviewId: string,
    input: UpdateItemReviewInput,
  ): Promise<ItemReviewDto> {
    reviewId = requireUuid(reviewId, "reviewId");
    const aggregate = this.#requireItem();
    const row = aggregate.reviews.find((review) => review.id === reviewId);
    if (row === undefined) {
      throw new NotFoundError(`review ${reviewId} is not on ${this.key}`);
    }
    if (!isOwner(ctx, row.userId)) {
      throw new ForbiddenError(`review ${reviewId} is not yours`);
    }

    const patch: { score?: number; text?: unknown; updatedAt?: Date } = {};
    if (input.score !== undefined) patch.score = requireScore(input.score);
    if (input.text !== undefined) patch.text = parseReviewText(input.text);
    if (Object.keys(patch).length === 0) {
      return reviewRowToDto(aggregate.ref.type, row);
    }
    patch.updatedAt = new Date();

    await this.tx(async (tx) => {
      await tx
        .update(itemReviews)
        .set(patch)
        .where(eq(itemReviews.id, reviewId));
    });
    await this.reload();
    const reloaded = this.#requireItem();
    const updated = reloaded.reviews.find((review) => review.id === reviewId);
    if (updated === undefined) {
      throw new ConflictError(`review ${reviewId} vanished mid-update`);
    }
    return reviewRowToDto(reloaded.ref.type, updated);
  }

  async deleteReview(ctx: Ctx, reviewId: string): Promise<DeletedItemReview> {
    reviewId = requireUuid(reviewId, "reviewId");
    const aggregate = this.#requireItem();
    const row = aggregate.reviews.find((review) => review.id === reviewId);
    if (row === undefined) {
      throw new NotFoundError(`review ${reviewId} is not on ${this.key}`);
    }
    if (!isOwner(ctx, row.userId)) {
      throw new ForbiddenError(`review ${reviewId} is not yours`);
    }

    await this.tx(async (tx) => {
      await tx.delete(itemReviews).where(eq(itemReviews.id, reviewId));
    });
    this.#removedReviews.set(reviewId, {
      userId: row.userId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      at: Date.now(),
    });
    await this.reload();
    return { id: reviewId };
  }

  /**
   * F-148, F-68: the original `createdAt` and `updatedAt` of `reviewId` if this activation deleted
   * it within the window and `userId` wrote it — consumed, so it restores
   * once — else `null`. Someone else re-using the id gets a fresh stamp.
   */
  #takeRemovedReview(
    reviewId: string,
    userId: string,
  ): { readonly createdAt: Date; readonly updatedAt: Date } | null {
    const now = Date.now();
    for (const [id, entry] of this.#removedReviews) {
      if (now - entry.at > REVIEW_RESTORE_WINDOW_MS) {
        this.#removedReviews.delete(id);
      }
    }
    const entry = this.#removedReviews.get(reviewId);
    if (entry === undefined || entry.userId !== userId) return null;
    this.#removedReviews.delete(reviewId);
    return { createdAt: entry.createdAt, updatedAt: entry.updatedAt };
  }

  /* ---------------------------------------------------------------------- */
  /* Brands                                                                  */
  /* ---------------------------------------------------------------------- */

  /**
   * Item creator only — today's `item_brands` insert check is exactly
   * "`<type>.created_by_id = session user`". `BrandRegistryActor` is what mints
   * the `brandId`; this only records the link.
   *
   * Idempotent on `(item, brandId)`, which is also how a re-delivered
   * `ItemOnboardingActor.confirm` produces one link rather than two.
   *
   * A `brandId` that names no brand is a `NotFoundError` (wave B hardening):
   * it used to reach the insert and come back as a raw
   * `item_brands_brand_id_brands_id_fkey` violation — a 500.
   */
  async linkBrand(ctx: Ctx, input: LinkItemBrandInput): Promise<ItemBrandDto> {
    const aggregate = this.#requireItem();
    this.#requireCreator(ctx, aggregate.row.createdById, "link a brand to it");
    const brandId = requireUuid(input.brandId, "brandId");
    const isPrimary = input.isPrimary ?? false;

    const existing = aggregate.brands.find((row) => row.brandId === brandId);
    if (existing !== undefined) {
      if ((existing.isPrimary ?? false) === isPrimary) {
        return brandRowToDto(aggregate.ref.type, existing);
      }
      await this.tx(async (tx) => {
        await tx
          .update(itemBrands)
          .set({ isPrimary })
          .where(eq(itemBrands.id, existing.id));
        // Primary first is the embedded order (`#brandNames`).
        await this.#enqueueBrandRegenerate(tx, ctx, aggregate.ref);
      });
      await this.reload();
      const reloaded = this.#requireItem();
      const row = reloaded.brands.find((brand) => brand.brandId === brandId);
      if (row === undefined) {
        throw new ConflictError(`item brand ${brandId} vanished mid-update`);
      }
      return brandRowToDto(reloaded.ref.type, row);
    }

    await this.#requireBrandExists(brandId);
    const linkId = randomUUID();
    await this.tx(async (tx) => {
      await tx.insert(itemBrands).values({
        id: linkId,
        brandId,
        isPrimary,
        ...BRANDS.values(aggregate.ref),
      });
      await this.#enqueueBrandRegenerate(tx, ctx, aggregate.ref);
    }).catch((error: unknown) => {
      throw translateBrandForeignKey(error, brandId);
    });
    await this.reload();
    const reloaded = this.#requireItem();
    const row = reloaded.brands.find((brand) => brand.brandId === brandId);
    if (row === undefined) {
      throw new ConflictError(`item brand ${brandId} was not written`);
    }
    return brandRowToDto(reloaded.ref.type, row);
  }

  /**
   * Item creator only. **Idempotent** (wave B hardening): a brand that is
   * not linked — never was, or a previous call already unlinked it — is the
   * state asked for, so the answer is the same `{ brandId }` and nothing is
   * written. It used to be a `NotFoundError`, which made a retried clear
   * (the edit form's, after its first answer was lost) fail forever: the
   * page still showed the brand, and every Save asked to unlink a link that
   * was already gone.
   */
  async unlinkBrand(ctx: Ctx, brandId: string): Promise<UnlinkedItemBrand> {
    brandId = requireUuid(brandId, "brandId");
    const aggregate = this.#requireItem();
    this.#requireCreator(
      ctx,
      aggregate.row.createdById,
      "unlink a brand from it",
    );
    const row = aggregate.brands.find((brand) => brand.brandId === brandId);
    if (row === undefined) return { brandId };

    await this.tx(async (tx) => {
      await tx.delete(itemBrands).where(eq(itemBrands.id, row.id));
      await this.#enqueueBrandRegenerate(tx, ctx, aggregate.ref);
    });
    await this.reload();
    return { brandId };
  }

  /**
   * X19 / D8 — "Wrong brand? Change it", as one turn: `brandId` becomes the
   * primary, `replacesBrandId` (the brand the page showed) is unlinked, and
   * any other primary is demoted, so the item ends with exactly one. Creator
   * only, like `linkBrand` — whose two calls this replaces, which could leave
   * an item with both brands (or neither) when the second failed.
   *
   * Idempotent: when `brandId` is already the only primary and
   * `replacesBrandId` is no longer linked, nothing is written — so a retried
   * request, or an Undo of an Undo, is a no-op rather than an error. A
   * `brandId` that names no brand is a `NotFoundError`, never a raw FK. One
   * `regenerateVector` is enqueued when anything changed (the brand names are
   * embedded, N08).
   */
  async replacePrimaryBrand(
    ctx: Ctx,
    input: ReplaceItemBrandInput,
  ): Promise<ItemBrandDto> {
    const aggregate = this.#requireItem();
    this.#requireCreator(ctx, aggregate.row.createdById, "change its brand");
    const brandId = requireUuid(input.brandId, "brandId");
    const replacesBrandId =
      input.replacesBrandId === null || input.replacesBrandId === undefined
        ? null
        : requireUuid(input.replacesBrandId, "replacesBrandId");

    const links = aggregate.brands;
    const target = links.find((row) => row.brandId === brandId);
    const toUnlink =
      replacesBrandId === null || replacesBrandId === brandId
        ? undefined
        : links.find((row) => row.brandId === replacesBrandId);
    const toDemote = links.filter(
      (row) =>
        row.brandId !== brandId &&
        row.id !== toUnlink?.id &&
        (row.isPrimary ?? false),
    );
    const settled =
      target !== undefined &&
      (target.isPrimary ?? false) &&
      toUnlink === undefined &&
      toDemote.length === 0;

    if (!settled) {
      // Only a new link can name a brand that does not exist; an existing
      // link's brand row is there (`ON DELETE CASCADE` would have taken it).
      if (target === undefined) await this.#requireBrandExists(brandId);
      await this.tx(async (tx) => {
        if (toUnlink !== undefined) {
          await tx.delete(itemBrands).where(eq(itemBrands.id, toUnlink.id));
        }
        if (toDemote.length > 0) {
          await tx
            .update(itemBrands)
            .set({ isPrimary: false })
            .where(
              inArray(
                itemBrands.id,
                toDemote.map((row) => row.id),
              ),
            );
        }
        if (target === undefined) {
          await tx.insert(itemBrands).values({
            id: randomUUID(),
            brandId,
            isPrimary: true,
            ...BRANDS.values(aggregate.ref),
          });
        } else if (!(target.isPrimary ?? false)) {
          await tx
            .update(itemBrands)
            .set({ isPrimary: true })
            .where(eq(itemBrands.id, target.id));
        }
        await this.#enqueueBrandRegenerate(tx, ctx, aggregate.ref);
      }).catch((error: unknown) => {
        throw translateBrandForeignKey(error, brandId);
      });
      await this.reload();
    }
    const reloaded = this.#requireItem();
    const row = reloaded.brands.find((brand) => brand.brandId === brandId);
    if (row === undefined) {
      throw new ConflictError(`item brand ${brandId} was not written`);
    }
    return brandRowToDto(reloaded.ref.type, row);
  }

  /**
   * The brand a new link names has to exist. Checked before the write so the
   * answer is a typed `NotFoundError`; `translateBrandForeignKey` covers the
   * brand that disappears between this read and the insert.
   */
  async #requireBrandExists(brandId: string): Promise<void> {
    const [row] = await this.db
      .select({ id: brandsTable.id })
      .from(brandsTable)
      .where(eq(brandsTable.id, brandId))
      .limit(1);
    if (row === undefined) {
      throw new NotFoundError(`brand ${brandId} not found`);
    }
  }

  /**
   * X19 — where the creator's "Re-read label" and "Suggest details" would run.
   * `null` for anyone but the creator: the edit page shows neither, and the
   * GraphQL field says nothing about another person's onboarding.
   *
   * Reads `item_onboardings` (§1.2 governs writers; `#embeddingImageIds` reads
   * the same two columns). The model calls themselves run in
   * `ItemOnboardingActor`, never here — `no-external-calls.test.ts`.
   */
  async correctionSource(ctx: Ctx): Promise<ItemCorrectionSource | null> {
    const aggregate = this.#requireItem();
    if (!isOwner(ctx, aggregate.row.createdById)) return null;
    const onboardingId = aggregate.row.itemOnboardingId;
    if (onboardingId === null) return { onboardingId: null, hasLabel: false };
    const [labels] = await this.db
      .select({
        front: itemOnboardings.frontLabelImageId,
        back: itemOnboardings.backLabelImageId,
      })
      .from(itemOnboardings)
      .where(eq(itemOnboardings.id, onboardingId));
    if (labels === undefined) return { onboardingId: null, hasLabel: false };
    return {
      onboardingId,
      hasLabel: labels.front !== null || labels.back !== null,
    };
  }

  /* ---------------------------------------------------------------------- */
  /* Vectors                                                                 */
  /* ---------------------------------------------------------------------- */

  /**
   * `system`, via the outbox (§2.1). The embedding is the one model-shaped
   * dependency in this actor and it is deliberately *not* reachable from a
   * request: the outbox delivers it, so a 30-second model call can only ever
   * block this item's own background turn.
   *
   * **Idempotent without an idempotency key** (§8.4's "naturally idempotent"
   * branch): the row is keyed on the item's own polymorphic column, and a
   * delivery whose vector is already newer than the item row skips *before*
   * calling the model — so a redelivery costs a `SELECT`, not an embedding.
   */
  async regenerateVector(ctx: Ctx): Promise<RegenerateVectorResult> {
    requirePrivileged(
      ctx,
      `only a system or admin caller may regenerate the vector of ${this.key}`,
    );
    const { type, id } = this.#itemRef();
    // B8: a drink taken back (`takeBackCreated`) before its follow-up came.
    // Nothing is left to embed, and no retry changes that.
    const gone = {
      itemId: id,
      itemType: type,
      skipped: true,
      reason: "the item is gone",
    } as const;
    if (this.aggregate === null) return gone;
    const aggregate = this.#requireItem();

    const { ref, row, vector } = aggregate;
    // Which embedding this process makes, and so what a fresh row must have
    // been made by: the configured model, over the images it would send now.
    // `null` with no provider installed, which leaves the timestamp to decide.
    const model = embeddingModel();
    const imageFileIds =
      model?.acceptsImages === true
        ? await this.#embeddingImageIds(aggregate)
        : [];
    const images = imageSetKey(imageFileIds);
    // N08: the text names the item's brands, and its key is part of the
    // vector's identity — so a brand linked since, or an older text format,
    // reads as stale even though no item column changed.
    const text = embeddingTextFor(
      ref,
      row,
      await this.#brandNames(aggregate.brands),
    );
    const textKey = embeddingTextKey(text);
    const outcome = await regenerateIfStale(
      vector,
      [row.updatedAt],
      {
        embed: () => this.#embed(ctx, { text, imageFileIds }),
        // One upsert on the item's own unique column, whether or not a row
        // was seen (`item_vectors_one_per_item`). Two activations of one item
        // that both found no vector — a placement split-brain — used to race
        // to a plain insert, and the second failed on the unique index; now it
        // overwrites. `updated_at` is the database's clock on both paths, the
        // clock every input timestamp it is compared against was written with.
        // `embedding_model` is what `EmbeddingActor` says made the vector.
        write: (embedded) =>
          this.tx(async (tx) => {
            const identity = {
              vector: halfvec(embedded.vector),
              updatedAt: sql`now()`,
              embeddingModel: embedded.model,
              embeddingImages: images,
              embeddingText: textKey,
            };
            await tx
              .insert(itemVectors)
              .values({ ...VECTORS.values(ref), ...identity })
              .onConflictDoUpdate({
                target: VECTORS.columns[ref.type],
                set: identity,
              });
          }),
      },
      model === null
        ? { text: textKey }
        : { model: model.key, images, text: textKey },
    ).catch((error: unknown) => {
      // The same, taken back while the model was asked.
      if (pgErrorOf(error)?.code === "23503") return "gone" as const;
      throw error;
    });
    if (outcome === "gone") {
      await this.reload();
      return gone;
    }
    if (outcome === "fresh") {
      return {
        itemId: ref.id,
        itemType: ref.type,
        skipped: true,
        reason: "vector is newer than the item row",
      };
    }

    await this.reload();
    return {
      itemId: ref.id,
      itemType: ref.type,
      skipped: false,
      reason:
        outcome === "first vector"
          ? "first vector"
          : outcome === "embedding changed"
            ? "embedding changed"
            : "item changed",
    };
  }

  /**
   * The one brand the item page names as its maker (`shownBrand`): the
   * primary link, else the newest. `brands` is `BrandActor`'s table and any
   * signed-in stranger may read all of it, so it is read fresh and only its
   * name leaves here.
   */
  async #makerName(links: readonly ItemBrandRow[]): Promise<string | null> {
    const link = links.find((row) => row.isPrimary === true) ?? links[0];
    if (link === undefined) return null;
    const [row] = await this.db
      .select({ name: brandsTable.name })
      .from(brandsTable)
      .where(eq(brandsTable.id, link.brandId));
    return row?.name ?? null;
  }

  /**
   * The names of the brands linked to this item, primary first and then by
   * name — the order `embeddingTextFor` writes them in, so the text (and its
   * key) does not change with the order the links happen to load in.
   *
   * `brands` is `BrandActor`'s table; this reads it fresh, inside
   * `regenerateVector`, and caches nothing (§1.3).
   */
  async #brandNames(links: readonly ItemBrandRow[]): Promise<string[]> {
    if (links.length === 0) return [];
    const rows = await this.db
      .select({ id: brandsTable.id, name: brandsTable.name })
      .from(brandsTable)
      .where(
        inArray(
          brandsTable.id,
          links.map((link) => link.brandId),
        ),
      );
    const nameOf = new Map(rows.map((row) => [row.id, row.name]));
    // Code-unit order, not `localeCompare`: the text is hashed into
    // `embedding_text`, and an ICU or locale difference between processes
    // must not make an unchanged item read as stale.
    return links
      .map((link) => ({
        primary: link.isPrimary === true,
        name: nameOf.get(link.brandId),
      }))
      .filter(
        (link): link is { primary: boolean; name: string } =>
          link.name !== undefined,
      )
      .sort(
        (a, b) =>
          Number(b.primary) - Number(a.primary) ||
          (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
      )
      .map((link) => link.name);
  }

  /**
   * The files legacy production embedded with an item's text
   * (`generateItemVector`, `82450ad1`): the front and back label its
   * onboarding photographed, then its most recent image — in that order, each
   * once. At most three, inside `gemini-embedding-2`'s six.
   *
   * One narrowing legacy did not have: the most recent **public** image
   * (`vectorDisplayFileId`). Legacy took the newest whatever its visibility,
   * so somebody's private photo shaped the vector every viewer's search ranks
   * against. Per-photo vectors (`item_image_vectors`) are unaffected — they
   * are filtered by visibility at search time instead.
   *
   * `item_onboardings` is `ItemOnboardingActor`'s table; this only reads it
   * (§1.2 is about writers). A missing or unlabelled onboarding contributes
   * nothing, as it did in legacy.
   */
  async #embeddingImageIds(
    aggregate: Extract<ItemAggregate, { kind: "item" }>,
  ): Promise<string[]> {
    const ids: string[] = [];
    const onboardingId = aggregate.row.itemOnboardingId;
    if (onboardingId !== null) {
      const [labels] = await this.db
        .select({
          front: itemOnboardings.frontLabelImageId,
          back: itemOnboardings.backLabelImageId,
        })
        .from(itemOnboardings)
        .where(eq(itemOnboardings.id, onboardingId));
      if (labels?.front) ids.push(labels.front);
      if (labels?.back) ids.push(labels.back);
    }
    const display = vectorDisplayFileId(aggregate.images);
    if (display !== null) ids.push(display);
    return [...new Set(ids)];
  }

  /* ---------------------------------------------------------------------- */
  /* The seventh key namespace: `generic_items`                              */
  /* ---------------------------------------------------------------------- */

  async getGeneric(ctx: Ctx): Promise<GenericItemDto> {
    const aggregate = this.#requireGeneric();
    requireSignedIn(ctx, "view a generic item");
    return genericRowToDto(aggregate.row);
  }

  /** Idempotent on `this.key`, like `create`. */
  async createGeneric(
    ctx: Ctx,
    input: CreateGenericItemInput,
  ): Promise<GenericItemDto> {
    const key = this.#key();
    if (key.kind !== "generic") {
      throw new ValidationError(
        `${this.key} is an item key; use create, not createGeneric`,
      );
    }
    requireSignedIn(ctx, "create a generic item");
    if (this.aggregate !== null) {
      return genericRowToDto(this.#requireGeneric().row);
    }

    const name = input.name.trim();
    if (name.length === 0) {
      throw new ValidationError("generic item name must not be blank");
    }
    const category = input.category.trim();
    if (category.length === 0) {
      throw new ValidationError("generic item category must not be blank");
    }
    requireGenericKind(input.kind);

    try {
      await this.tx(async (tx) => {
        await tx
          .insert(genericItems)
          .values({
            id: key.id,
            name,
            category,
            subcategory: input.subcategory ?? null,
            itemType: input.kind,
            description: input.description ?? null,
            isSubstitutable: input.isSubstitutable ?? true,
            // `generic_items.created_by_id` is nullable and `ON DELETE SET
            // NULL`, unlike the six item tables' NOT NULL creator.
            createdById: ctx.viewerId,
          })
          .onConflictDoNothing({ target: genericItems.id });
      });
    } catch (error) {
      throw translateGenericUniqueViolation(error, name, category);
    }

    await this.reload();
    return genericRowToDto(this.#requireGeneric().row);
  }

  /** Creator only (or admin/system); `created_by_id` may legitimately be null. */
  async updateGeneric(
    ctx: Ctx,
    input: UpdateGenericItemInput,
  ): Promise<GenericItemDto> {
    const aggregate = this.#requireGeneric();
    if (!bypassesPolicy(ctx)) {
      if (aggregate.row.createdById === null) {
        throw new ForbiddenError(
          `generic item ${this.key} has no creator; only an admin may edit it`,
        );
      }
      this.#requireCreator(ctx, aggregate.row.createdById, "update it");
    }

    const patch: Partial<typeof genericItems.$inferInsert> = {};
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (name.length === 0) {
        throw new ValidationError("generic item name must not be blank");
      }
      patch.name = name;
    }
    if (input.category !== undefined) {
      const category = input.category.trim();
      if (category.length === 0) {
        throw new ValidationError("generic item category must not be blank");
      }
      patch.category = category;
    }
    if (input.subcategory !== undefined) patch.subcategory = input.subcategory;
    if (input.kind !== undefined) {
      patch.itemType = requireGenericKind(input.kind);
    }
    if (input.description !== undefined) patch.description = input.description;
    if (input.isSubstitutable !== undefined) {
      patch.isSubstitutable = input.isSubstitutable ?? true;
    }
    if (Object.keys(patch).length === 0) return genericRowToDto(aggregate.row);

    try {
      await this.tx(async (tx) => {
        await tx
          .update(genericItems)
          .set(patch)
          .where(eq(genericItems.id, aggregate.row.id));
      });
    } catch (error) {
      throw translateGenericUniqueViolation(
        error,
        patch.name ?? aggregate.row.name,
        patch.category ?? aggregate.row.category,
      );
    }

    await this.reload();
    return genericRowToDto(this.#requireGeneric().row);
  }

  /* ---------------------------------------------------------------------- */
  /* The update patch and the write it becomes                               */
  /* ---------------------------------------------------------------------- */

  /**
   * The per-table NOT NULL columns are enforced by `requireItemAttributes`
   * (contracts) before the insert rather than by a Postgres error, because
   * "null value in column \"style\" violates not-null constraint" is not
   * something a client can act on. **The check lives in `contracts`**, not
   * here, because this actor is not the only place it has to run: A7c found
   * that `ItemOnboardingActor.confirm` reaches `create` *through the outbox*,
   * so a rejection raised here reaches a dead-letter table rather than the
   * caller. Anything that enqueues an `ItemActor.create` calls the same
   * function before writing the outbox row; `create`'s call is the backstop.
   */
  #updateValues(
    type: ItemType,
    input: UpdateItemInput,
  ): Record<string, unknown> {
    const patch: Record<string, unknown> = {};
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (name.length === 0) {
        throw new ValidationError("item name must not be blank");
      }
      patch.name = name;
    }
    if (input.description !== undefined) patch.description = input.description;
    if (input.country !== undefined) patch.country = input.country;

    const bag = input[ITEM_TYPE_SPECS[type].bag as keyof UpdateItemInput];
    Object.assign(
      patch,
      attributeColumns(
        type,
        bag as Readonly<Record<string, unknown>> | null | undefined,
      ),
    );
    return patch;
  }

  /**
   * `updated_at` is not written here: every item table's `BEFORE UPDATE`
   * trigger stamps it with the database's `now()` — one function,
   * `set_current_timestamp_updated_at`, on all six since
   * `20260928181546_one_updated_at_trigger_function`
   * (`../lib/updated-at-triggers.test.ts` proves each fires). That is the clock
   * `regenerateVector`'s freshness test compares against, and the trigger
   * overwrote any value written here anyway.
   *
   * `patch` is keyed by row property by construction (`attributeColumns`), so
   * each arm's cast only restores the table type the switch already narrowed.
   */
  async #updateRow(
    tx: DbOrTx,
    ref: ItemRef,
    patch: Record<string, unknown>,
  ): Promise<void> {
    const set = <T extends ItemType>(_type: T) =>
      patch as Partial<ItemInsertOf<T>>;
    switch (ref.type) {
      case "WINE":
        await tx.update(wines).set(set("WINE")).where(eq(wines.id, ref.id));
        return;
      case "BEER":
        await tx.update(beers).set(set("BEER")).where(eq(beers.id, ref.id));
        return;
      case "SPIRIT":
        await tx
          .update(spirits)
          .set(set("SPIRIT"))
          .where(eq(spirits.id, ref.id));
        return;
      case "COFFEE":
        await tx
          .update(coffees)
          .set(set("COFFEE"))
          .where(eq(coffees.id, ref.id));
        return;
      case "SAKE":
        await tx.update(sakes).set(set("SAKE")).where(eq(sakes.id, ref.id));
        return;
      case "TEA":
        await tx.update(teas).set(set("TEA")).where(eq(teas.id, ref.id));
        return;
      default:
        assertNever(ref.type, "item type");
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Pure helpers                                                                */
/* -------------------------------------------------------------------------- */

const requireGenericKind = (kind: string): GenericItemKind => {
  if (!isGenericItemKind(kind)) {
    throw new ValidationError(
      `"${kind}" is not a generic item kind (generic_items_item_type_check)`,
    );
  }
  return kind;
};

/**
 * `item_reviews.text` is a `json` column whose shape the client owns (rich-text
 * nodes today). Accept either JSON or a plain string; store `null` for absent.
 */
const parseReviewText = (text: string | null | undefined): unknown => {
  if (text === undefined || text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

/**
 * Whether anything but the item itself names it (D10): every table that points
 * at an item, less its vector, brand links and flavour profile, which are the
 * item's own. The last three hold an id with no foreign key,
 * so a delete would leave them naming nothing without a word: a removed log
 * that can still be put back, an Undo step of a list, a skip. The database
 * would let two more go silently, a scan's suggestion and a menu line's drink.
 *
 * A removed log does not count where it is the one the drink was made for: a
 * `CHECK_IN_NEW` of `actorUserId`'s takes out both, and putting that log back
 * by itself is refused from then on, as for any drink that has gone.
 *
 * `batch_entries` is left out: the batch that made the item is asking, and so
 * is `imageId`, the photo that batch gave it.
 */
const isItemNamed = async (
  tx: DbOrTx,
  ref: ItemRef,
  actorUserId: string,
  imageId: string | null,
): Promise<boolean> => {
  const named = (
    [
      "cellarItems",
      "checkIns",
      "itemImage",
      "itemReviews",
      "itemFavorites",
      "itemBrewPrefs",
      "wantToTry",
      "tierListItems",
      "recipeIngredients",
      "itemMatchSuggestions",
      "placeMenuItems",
    ] as const
  ).map((arc): SQL => {
    const { table } = ARCS[arc];
    const own =
      arc === "itemImage" && imageId !== null
        ? sql` and ${itemImage.id} <> ${imageId}`
        : sql``;
    return sql`exists (select 1 from ${table} where ${ARCS[arc].where(ref)}${own})`;
  });
  const { rows } = await tx.execute<{ readonly named: boolean }>(sql`
    select ${sql.join(named, sql` or `)}
      or exists (select 1 from ${checkInTrash}
                 where ${checkInTrash.row}::text like ${`%${ref.id}%`}
                   and ${checkInTrash.removalId}::text not in (
                     select coalesce(lower(${jobs.payload} ->> 'checkInId'), '')
                     from ${jobs}
                     join ${batchEntries} on ${batchEntries.batchId} = ${jobs.id}
                     where ${jobs.kind} = 'bottle-batch'
                       and ${jobs.createdBy} = ${actorUserId}
                       and ${jobs.payload} ->> 'action' = 'CHECK_IN_NEW'
                       and ${batchEntries.createdItemId} = ${ref.id}
                   ))
      or exists (select 1 from ${tierListHistory}
                 where ${tierListHistory.change}::text like ${`%${ref.id}%`})
      or exists (select 1 from ${drinkTonightSkips}
                 where ${drinkTonightSkips.itemId} = ${ref.id}
                   and ${drinkTonightSkips.until} > now()) as named
  `);
  return rows[0]?.named !== false;
};

const pgErrorOf = (
  error: unknown,
): { code?: unknown; constraint?: unknown } | undefined => {
  if (!(error instanceof Error)) return undefined;
  const cause = (error as { cause?: unknown }).cause;
  return (cause instanceof Error ? cause : error) as {
    code?: unknown;
    constraint?: unknown;
  };
};

/**
 * A link insert that lost its brand mid-turn: the brand row was deleted
 * between `#requireBrandExists` and the insert. The same `NotFoundError` the
 * check gives, not a raw 23503.
 */
const translateBrandForeignKey = (error: unknown, brandId: string): unknown => {
  const pg = pgErrorOf(error);
  return pg?.code === "23503" &&
    pg.constraint === "item_brands_brand_id_brands_id_fkey"
    ? new NotFoundError(`brand ${brandId} not found`)
    : error;
};

/** `idx_generic_items_name_category` is a UNIQUE CONSTRAINT, not an index. */
const translateGenericUniqueViolation = (
  error: unknown,
  name: string,
  category: string,
): unknown => {
  const pg = pgErrorOf(error);
  if (
    pg?.code === "23505" &&
    pg?.constraint === "idx_generic_items_name_category"
  ) {
    return new ConflictError(
      `a generic item named "${name}" already exists in category "${category}"`,
    );
  }
  return error;
};
