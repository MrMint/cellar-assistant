/**
 * The `Item` aggregate as `services/api` sees it (migration plan §2.1, `ItemActor`).
 *
 * Six physical tables — `wines`, `beers`, `spirits`, `coffees`, `sakes`,
 * `teas` — plus a six-column polymorphic foreign key are hidden behind one
 * actor and, in GraphQL, behind one `Item` interface (§9 defers consolidating
 * the tables; the interface is what makes that deferral safe).
 *
 * ## `generic` is a key namespace, not an `ItemType` (settled by B2)
 *
 * §2.1 keys `ItemActor` by `type ∈ wine | beer | spirit | coffee | sake | tea |
 * generic`, while `ITEM_TYPES` below has only six values. **Both are right,
 * about different things**, and B2 checked it against the live database:
 *
 * - `item_type` is a Postgres enum whose values are exactly the six. Its only
 *   referencing column is `item_favorites.type`, so a generic item cannot even
 *   be favourited.
 * - `generic_items.item_type` is a *`text`* column with its own check
 *   constraint over the six item types, lowercase, plus `ingredient`, which
 *   `item_type` cannot represent. It categorises an ingredient; it does not
 *   select a table. (It lacked `sake` and `tea` until
 *   `20260928043100_generic_items_sake_tea_kinds`, so a sake or tea ingredient
 *   was filed as `ingredient`.)
 * - None of `item_image`, `item_vectors`, `item_reviews`, `item_brands` or
 *   `cellar_items` has a `generic_item_id` column. Each carries exactly six
 *   polymorphic columns under a `num_nonnulls(…) = 1` check. A generic item
 *   therefore has no images, no vector, no reviews, no brands, and cannot sit
 *   in a cellar — which is what `Item` means.
 * - `generic_items`' only referent is `recipe_ingredients.generic_item_id`.
 *
 * So `ItemActor`'s **key space** has seven namespaces (it is the single writer
 * of `generic_items`, per §3), and the **`Item` interface and `ItemType`** have
 * six. `GenericItemDto` below is deliberately not a member of `ItemDto`, and
 * `getGeneric` / `createGeneric` / `updateGeneric` are deliberately separate
 * methods: a generic item shares an actor class with an item and shares
 * nothing else. B6 surfaces it on `RecipeIngredient`.
 *
 * **These DTOs are the wire shape, not the row shape.** `numeric` columns cross
 * the Dapr wire as JSON numbers and `timestamptz` as ISO-8601 strings; the
 * actor is responsible for that conversion, because `services/api` has no Drizzle
 * and no database.
 *
 * B2 owns `ItemActor` and will extend these. Fields listed here are the ones
 * the six tables actually have today.
 */
import type { ActorDescriptor } from "./actors.ts";
import type { TakeBackCreatedResult } from "./batches.ts";
import type { Ctx } from "./ctx.ts";
import { ValidationError } from "./errors.ts";
import {
  byItemType,
  ITEM_TYPE_SPECS,
  type ItemAttributeBag,
  type ItemAttributesInputOf,
  type ItemAttributesOf,
  type ItemTypeSpec,
  itemAttributeEntries,
  type Simplify,
} from "./item-types.ts";
import type { CappedList, Page, PageArgs } from "./page.ts";
import type { SeenAtDto, SeenAtInput } from "./places.ts";
import type { SharedItemDto } from "./share.ts";

/** Exactly the values of the `item_type` Postgres enum. */
export const ITEM_TYPES = [
  "WINE",
  "BEER",
  "SPIRIT",
  "COFFEE",
  "SAKE",
  "TEA",
] as const;

export type ItemType = (typeof ITEM_TYPES)[number];

export const isItemType = (value: string): value is ItemType =>
  (ITEM_TYPES as readonly string[]).includes(value);

/** A typed reference to an item. What collection actors return (§2.2). */
export type ItemRef = { readonly type: ItemType; readonly id: string };

/**
 * `ItemActor` is keyed `type:itemId` with a lowercase type (§2.1). Every
 * resolver that reaches an item goes through this, so the key format is
 * decided once here rather than string-concatenated at twenty call sites.
 */
export const itemActorId = (ref: ItemRef): string =>
  `${ref.type.toLowerCase()}:${ref.id}`;

export const parseItemActorId = (actorId: string): ItemRef | null => {
  const separator = actorId.indexOf(":");
  if (separator < 1) return null;
  const type = actorId.slice(0, separator).toUpperCase();
  const id = actorId.slice(separator + 1);
  return isItemType(type) && id.length > 0 ? { type, id } : null;
};

/** The columns all six tables share. */
type ItemCore = {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  /** ISO-8601. */
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly createdById: string;
  readonly barcodeCode: string | null;
  readonly country: string | null;
};

/**
 * One concrete item as the wire carries it: the shared columns, the
 * discriminator, and the type's attributes exactly as `ITEM_TYPE_SPECS`
 * declares them (`item-types.ts`) — so the renames (`spiritType`, `sakeType`,
 * `vintageYear`) and the three required attributes are stated there, once.
 */
export type ItemDtoOf<T extends ItemType> = Simplify<
  ItemCore & { readonly type: T } & ItemAttributesOf<T>
>;

export type WineDto = ItemDtoOf<"WINE">;
export type BeerDto = ItemDtoOf<"BEER">;
export type SpiritDto = ItemDtoOf<"SPIRIT">;
export type CoffeeDto = ItemDtoOf<"COFFEE">;
export type SakeDto = ItemDtoOf<"SAKE">;
export type TeaDto = ItemDtoOf<"TEA">;

export type ItemDto =
  WineDto | BeerDto | SpiritDto | CoffeeDto | SakeDto | TeaDto;

/* -------------------------------------------------------------------------- */
/* The seventh key namespace: `generic_items`                                  */
/* -------------------------------------------------------------------------- */

/** The `ItemActor` key prefix for a `generic_items` row. Not an `ItemType`. */
export const GENERIC_ITEM_PREFIX = "generic";

/**
 * `generic_items.item_type` — a `text` check constraint, not `item_type`:
 * every item type, lowercase, plus `ingredient`. `item-types.test.ts` holds it
 * to `ITEM_TYPES`; `item-spec-schema.test.ts` (actors) to the constraint.
 */
export const GENERIC_ITEM_KINDS = [
  "beer",
  "coffee",
  "ingredient",
  "sake",
  "spirit",
  "tea",
  "wine",
] as const;
export type GenericItemKind = (typeof GENERIC_ITEM_KINDS)[number];

export const isGenericItemKind = (value: string): value is GenericItemKind =>
  (GENERIC_ITEM_KINDS as readonly string[]).includes(value);

/**
 * A `generic_items` row: a recipe ingredient like salt or "London dry gin".
 * Deliberately **not** a member of `ItemDto` — see the module doc.
 */
export type GenericItemDto = {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly subcategory: string | null;
  readonly kind: GenericItemKind;
  readonly description: string | null;
  readonly isSubstitutable: boolean;
  /** Nullable, and `ON DELETE SET NULL` — unlike the six item tables. */
  readonly createdById: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export const genericItemActorId = (id: string): string =>
  `${GENERIC_ITEM_PREFIX}:${id}`;

/**
 * `ItemActor`'s full key space: one of the six item types, or `generic`.
 * `parseItemActorId` stays six-only, because everything reaching an item
 * through the `Item` interface must never resolve a generic id by accident.
 */
export type ItemActorKey =
  | { readonly kind: "item"; readonly ref: ItemRef }
  | { readonly kind: "generic"; readonly id: string };

export const parseItemActorKey = (actorId: string): ItemActorKey | null => {
  const separator = actorId.indexOf(":");
  if (separator < 1) return null;
  const prefix = actorId.slice(0, separator);
  const id = actorId.slice(separator + 1);
  if (id.length === 0) return null;
  if (prefix === GENERIC_ITEM_PREFIX) return { kind: "generic", id };
  const ref = parseItemActorId(actorId);
  return ref === null ? null : { kind: "item", ref };
};

/* -------------------------------------------------------------------------- */
/* Satellite DTOs — `item_image`, `item_reviews`, `item_brands`                 */
/* -------------------------------------------------------------------------- */

/**
 * One `item_image` row. §2.1: "the item is public; `item_image` rows are
 * visible when `is_public` or owned by the viewer" — so a page of these is
 * already filtered by `ItemActor.images` and needs no second check.
 */
export type ItemImageDto = {
  readonly id: string;
  readonly itemId: string;
  readonly itemType: ItemType;
  /** `files.id`. */
  readonly fileId: string;
  /** Who uploaded it. */
  readonly userId: string;
  readonly isPublic: boolean;
  readonly placeholder: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

/** One `item_reviews` row. `text` is a `json` column, shape owned by the client. */
export type ItemReviewDto = {
  readonly id: string;
  readonly itemId: string;
  readonly itemType: ItemType;
  readonly userId: string;
  /** 0.5 – 5.0 in 0.5 steps; the check constraint is the authority. */
  readonly score: number;
  readonly text: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

/**
 * §2.1's `score`, "computed from reviews in memory; replaces the `_aggregate`
 * calls". `average` is `null` when there are no reviews — not `0`, which would
 * read as "everyone hated it".
 */
export type ItemScoreDto = {
  readonly average: number | null;
  readonly count: number;
};

/** One `item_brands` row: which brand, and whether it is the primary one. */
export type ItemBrandDto = {
  readonly id: string;
  readonly itemId: string;
  readonly itemType: ItemType;
  readonly brandId: string;
  readonly isPrimary: boolean;
  readonly createdAt: string;
};

/**
 * How many images and brands {@link ItemCardDto} carries. A card draws one
 * image (`images(first: 1)`) and a few brands (`brands(first: 3)`); a page that
 * asks for more than the card holds reads the list through `images`/`brands`
 * instead, so the cap changes the cost of a page and never its answer.
 */
export const ITEM_CARD_LIST_CAP = 3;

/**
 * `ItemActor.card`: everything a list card needs from one item, in **one**
 * actor call instead of five (`get`, `score`, `myReview`, `images`, `brands`).
 * Each part is exactly what its own method answers for the same ctx — the
 * images already filtered by `canSeeItemImage`, `myReview` `null` for a ctx
 * that names nobody — and the two lists are the first
 * {@link ITEM_CARD_LIST_CAP} rows with their true `totalCount`.
 */
export type ItemCardDto = {
  readonly item: ItemDto;
  readonly score: ItemScoreDto;
  readonly myReview: ItemReviewDto | null;
  readonly images: CappedList<ItemImageDto>;
  readonly brands: CappedList<ItemBrandDto>;
};

/**
 * perf-1202 (B5): {@link ItemCardDto} plus one named user's newest review, in
 * one turn — a tier-list row's item and its owner's verdict, which were a
 * `card` and a `reviewBy` call each.
 */
export type ItemCardWithReviewDto = {
  readonly card: ItemCardDto;
  readonly review: ItemReviewDto | null;
};

/* -------------------------------------------------------------------------- */
/* Inputs                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * The per-type attribute bags. GraphQL has no input unions, so `CreateItemInput`
 * carries all six as optional members and the actor requires the one matching
 * `type` — which is also where the per-table NOT NULL columns are enforced
 * (`wines.vintage`, `wines.style`, `spirits.type`, `coffees.description`).
 *
 * Each bag is `ItemAttributesInputOf<T>`, derived from `ITEM_TYPE_SPECS`.
 */
export type WineAttributesInput = ItemAttributesInputOf<"WINE">;
export type BeerAttributesInput = ItemAttributesInputOf<"BEER">;
export type SpiritAttributesInput = ItemAttributesInputOf<"SPIRIT">;
export type CoffeeAttributesInput = ItemAttributesInputOf<"COFFEE">;
export type SakeAttributesInput = ItemAttributesInputOf<"SAKE">;
export type TeaAttributesInput = ItemAttributesInputOf<"TEA">;

/** `{ wine?: WineAttributesInput | null, … }`, keyed by each spec's `bag`. */
export type ItemAttributesInput = {
  readonly [
    T in ItemType as ItemAttributeBag<T>
  ]?: ItemAttributesInputOf<T> | null;
};

export type CreateItemInput = ItemAttributesInput & {
  readonly name: string;
  readonly description?: string | null;
  readonly country?: string | null;
  /**
   * Ensured through `BarcodeActor.ensure` before the item row is written
   * (§8.5 lets an entity actor call `BarcodeActor` synchronously).
   */
  readonly barcodeCode?: string | null;
  readonly barcodeType?: string | null;
  /**
   * `NOT NULL` on `wines`, `beers`, `spirits` and `coffees`; nullable on
   * `sakes` and `teas`. `ItemOnboardingActor.confirm` always supplies it.
   */
  readonly itemOnboardingId?: string | null;
  /** `system` only — an outbox delivery has no viewer to attribute the row to. */
  readonly createdById?: string | null;
  /**
   * `system` only: hold back the new item's embedding and flavour profile by
   * this long. A batch passes `BATCH_FOLLOW_UP_DELAY_MS`, so 100 new drinks
   * don't put 200 model calls ahead of its next page (B8).
   */
  readonly followUpDelayMs?: number | null;
};

export type UpdateItemInput = ItemAttributesInput & {
  readonly name?: string;
  readonly description?: string | null;
  readonly country?: string | null;
};

/* -------------------------------------------------------------------------- */
/* The NOT NULL columns that have no GraphQL non-null to enforce them (A7c)    */
/* -------------------------------------------------------------------------- */

/**
 * Four columns are `NOT NULL` with no default and **invisible at the GraphQL
 * boundary**, because GraphQL has no input unions: `CreateItemInput` has to
 * carry all six attribute bags as optional, so `wine.style` cannot be `String!`
 * without making it required for beers too.
 *
 * They are listed here — in `contracts`, next to the types — rather than inside
 * `ItemActor`, because **`ItemActor` is the wrong place to be the only
 * enforcer.** `ItemOnboardingActor.confirm` reaches `ItemActor.create` through
 * the outbox (§8.5: entity → entity), so a violation raised inside `create` is
 * raised during *delivery*: the caller was already told the mutation succeeded,
 * the row retries for ~17 minutes and dead-letters where only Grafana looks,
 * and the item silently never appears. Anything that enqueues an
 * `ItemActor.create` must call `requireItemAttributes` **before** writing the
 * outbox row.
 *
 * `sakes` and `teas` have no such column — they were added after this flow and
 * every one of their attributes is nullable.
 *
 * **Derived from `ITEM_TYPE_SPECS`**: every attribute declared `required`,
 * then `description` where the spec says `descriptionRequired`.
 * `item-types.test.ts` pins the result to the list this used to spell out,
 * and `services/actors`' `item-spec-schema.test.ts` holds the spec's
 * requiredness to `information_schema`.
 */
export type RequiredItemAttribute = {
  /** The input path the caller has to fill in, for the error message. */
  readonly field: string;
  /** `<table>.<column>`, so the message says why it is required. */
  readonly column: string;
  /** Where to look: the per-type bag, or `CreateItemInput` itself. */
  readonly on: "attributes" | "input";
};

export const REQUIRED_ITEM_ATTRIBUTES: Record<
  ItemType,
  readonly RequiredItemAttribute[]
> = byItemType((type): readonly RequiredItemAttribute[] => {
  const spec: ItemTypeSpec = ITEM_TYPE_SPECS[type];
  return [
    ...itemAttributeEntries(type)
      .filter(([, attribute]) => attribute.required)
      .map(([field, attribute]) => ({
        field,
        column: `${spec.table}.${attribute.column}`,
        on: "attributes" as const,
      })),
    ...(spec.descriptionRequired
      ? [
          {
            field: "description",
            column: `${spec.table}.description`,
            on: "input" as const,
          },
        ]
      : []),
  ];
});

/** `CreateItemInput`'s attribute-bag key, per type — each spec's `bag`. */
export const ITEM_ATTRIBUTE_KEY = {
  WINE: ITEM_TYPE_SPECS.WINE.bag,
  BEER: ITEM_TYPE_SPECS.BEER.bag,
  SPIRIT: ITEM_TYPE_SPECS.SPIRIT.bag,
  COFFEE: ITEM_TYPE_SPECS.COFFEE.bag,
  SAKE: ITEM_TYPE_SPECS.SAKE.bag,
  TEA: ITEM_TYPE_SPECS.TEA.bag,
} as const satisfies {
  readonly [T in ItemType]: ItemAttributeBag<T> & keyof ItemAttributesInput;
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Throws a `ValidationError` naming the first missing field, or returns.
 *
 * Deliberately shallow: it checks presence, not type or reference-table
 * membership. A bad `style` is a foreign-key error the caller can read; a
 * *missing* one is the case that used to vanish.
 */
export const requireItemAttributes = (
  type: ItemType,
  input: Partial<CreateItemInput> & Record<string, unknown>,
): void => {
  const bagKey = ITEM_ATTRIBUTE_KEY[type];
  const rawBag = input[bagKey];
  if (rawBag !== undefined && rawBag !== null && !isPlainObject(rawBag)) {
    throw new ValidationError(
      `${bagKey} attributes must be an object, got ${Array.isArray(rawBag) ? "an array" : typeof rawBag}`,
    );
  }
  const bag: Record<string, unknown> = isPlainObject(rawBag) ? rawBag : {};

  for (const required of REQUIRED_ITEM_ATTRIBUTES[type]) {
    const value =
      required.on === "attributes"
        ? bag[required.field]
        : input[required.field];
    if (value === undefined || value === null || value === "") {
      throw new ValidationError(
        `a ${type.toLowerCase()} needs ${required.on === "attributes" ? `${bagKey}.${required.field}` : required.field}` +
          ` (${required.column} is NOT NULL)`,
      );
    }
  }

  // X19: a non-vintage-capable attribute (`wines.vintage`) is nullable, but
  // its NULL *means* non-vintage — so it has to be answered, not left out.
  // An explicit `null` is the answer "NV"; an absent key is a caller that
  // never asked, and storing it would file an undated wine as NV. Checked on
  // presence only (the key may hold `null`), which JSON — the outbox payload,
  // Dapr's wire — preserves where it drops `undefined`.
  for (const [field, attribute] of itemAttributeEntries(type)) {
    if (attribute.nonVintage !== true) continue;
    if (bag[field] === undefined || bag[field] === "") {
      throw new ValidationError(
        `a ${type.toLowerCase()} needs ${bagKey}.${field}: a year, or null ` +
          `for a non-vintage (NV) ${type.toLowerCase()} — leaving it out ` +
          "would file it as NV without anyone having said so",
      );
    }
  }
};

export type CreateGenericItemInput = {
  readonly name: string;
  readonly category: string;
  readonly subcategory?: string | null;
  readonly kind: GenericItemKind;
  readonly description?: string | null;
  readonly isSubstitutable?: boolean | null;
};

export type UpdateGenericItemInput = {
  readonly name?: string;
  readonly category?: string;
  readonly subcategory?: string | null;
  readonly kind?: GenericItemKind;
  readonly description?: string | null;
  readonly isSubstitutable?: boolean | null;
};

export type AttachItemImageInput = {
  /** A `files.id` whose object `FileActor.verify` has confirmed. */
  readonly fileId: string;
  readonly isPublic?: boolean | null;
  readonly placeholder?: string | null;
  /** Mint it to make the call idempotent (§8.4). */
  readonly imageId?: string | null;
  /** A batch's: its models wait this long, as `create`'s do (B8). */
  readonly followUpDelayMs?: number | null;
};

export type AddItemReviewInput = {
  readonly score: number;
  readonly text?: string | null;
  /**
   * Mint it to make the call idempotent (§8.4). F-148: the id of the
   * viewer's own review they just deleted puts that review back with its
   * original `createdAt` (Undo of "Remove my rating"); there is no
   * `createdAt` input, so nothing else can backdate a review.
   */
  readonly reviewId?: string | null;
};

export type UpdateItemReviewInput = {
  readonly score?: number;
  readonly text?: string | null;
};

export type LinkItemBrandInput = {
  readonly brandId: string;
  readonly isPrimary?: boolean | null;
};

/**
 * `setBarcode`'s argument.
 *
 * **A bare `string | null` will not work over the outbox**, and this is the
 * same trap B4 hit with `confirmFriendship`: `enqueueOutbox` types `payload`
 * as `Record<string, unknown>` and `OutboxActor.deliver` invokes exactly
 * `method(systemCtx, payload)`, so a scalar second argument arrives as an
 * object. §2.1's prose (`linkItem` → the item half) implies the scalar; the
 * real signature is this.
 */
export type SetItemBarcodeInput = {
  /** `null` clears the link. */
  readonly code: string | null;
};

export type DeletedItemReview = { readonly id: string };
export type UnlinkedItemBrand = { readonly brandId: string };

/**
 * X19 / D8 — "Wrong brand? Change it": one turn that makes `brandId` the
 * item's primary brand and drops the one it corrects.
 *
 * `replacesBrandId` is the brand the person saw and is correcting away from —
 * named by the caller rather than inferred, because an item's links are a set
 * and "the wrong one" is whichever the page showed (the primary, or the first
 * link when none is marked). It is unlinked; any *other* primary is demoted to
 * an ordinary link, so the item ends with exactly one primary. Absent or
 * `null`: nothing is unlinked (the item had no brand, or the person is adding
 * one). Naming the same brand twice is a no-op, and so is naming a link that is
 * already gone — an Undo of an Undo lands where it started.
 */
export type ReplaceItemBrandInput = {
  readonly brandId: string;
  readonly replacesBrandId?: string | null;
};

/**
 * X19 — what the item's creator can ask the AI for on its edit page, and what
 * it would read. `null` from `ItemActor.correctionSource` for anyone else.
 */
export type ItemCorrectionSource = {
  /**
   * The onboarding the item was created through — the actor its label re-read
   * and text suggestions run in (§8.5: a model call blocks one onboarding id,
   * never the item). `null` for a sake or tea added without one.
   */
  readonly onboardingId: string | null;
  /** That onboarding kept a front or back label photograph to re-read. */
  readonly hasLabel: boolean;
};
export type DetachedItemImage = { readonly id: string };

/** What an `ItemActor.regenerateVector` outbox row carries. */
export type RegenerateItemVectorPayload = {
  /**
   * `image`: an image was attached or detached while the configured embedding
   * takes images, so the vector's image set changed (`embedding_images`).
   * `brand` (N08): a brand was linked, unlinked or made primary, and the
   * brands are part of the embedded text (`embedding_text`).
   */
  readonly reason: "create" | "update" | "image" | "brand";
  readonly itemType: ItemType;
  readonly itemId: string;
};

/**
 * What an `ItemActor.embedImage` outbox row carries (G32). Enqueued by
 * `attachImage` for the image it wrote, and by the vector re-embed job for an
 * image whose vector is missing or was made by another model.
 */
export type EmbedItemImagePayload = {
  readonly imageId: string;
};

/**
 * What an `ItemActor.generatePlaceholder` outbox row carries. Enqueued by
 * `attachImage` for the image it wrote, and by
 * `MaintenanceActor.backfillImagePlaceholders` for an image with no ThumbHash.
 */
export type GenerateItemImagePlaceholderPayload = {
  readonly imageId: string;
};

/** What `generatePlaceholder` reports back. `skipped`: nothing was written. */
export type GenerateItemImagePlaceholderResult = {
  readonly imageId: string;
  readonly skipped: boolean;
  readonly reason: string;
};

/** What `embedImage` reports back. `skipped`: already fresh, no model call. */
export type EmbedItemImageResult = {
  readonly imageId: string;
  readonly skipped: boolean;
  readonly reason: string;
};

/**
 * What `regenerateVector` reports back. `skipped` is the case §6 B2 asks for a
 * test on: nothing embedding-relevant changed, so no model call was made.
 */
export type RegenerateVectorResult = {
  readonly itemId: string;
  readonly itemType: ItemType;
  readonly skipped: boolean;
  readonly reason: string;
};

/* -------------------------------------------------------------------------- */
/* The actor                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * `ItemActor(type:itemId)` — entity actor, owned by **B2** (§2.1, §3).
 *
 * Owns the type's row in `wines | beers | spirits | coffees | sakes | teas |
 * generic_items`, plus `item_image`, `item_vectors`, `item_reviews` and
 * `item_brands`.
 *
 * The `*Generic` methods address the seventh key namespace and are the only
 * ones a `generic:<id>` actor answers; the rest throw `ValidationError` there,
 * and `getGeneric` throws on an item key. See the module doc for why they are
 * separate rather than polymorphic.
 *
 * **No method here awaits an external or AI call.** The one model-shaped
 * dependency, `regenerateVector`'s embedding, is delegated to `EmbeddingActor`
 * (C1) through an injected seam — the same shape `CellarActor.semanticQuery`
 * uses. `services/actors/src/lib/no-external-calls.test.ts` asserts it statically.
 */
export type ItemActorInterface = {
  get(ctx: Ctx): Promise<ItemDto>;
  /**
   * A list card's whole read in one call — {@link ItemCardDto}. The same
   * checks as `get`, `score`, `myReview`, `images` and `brands`, applied to
   * the same rows; no part of it is wider than its own method.
   */
  card(ctx: Ctx): Promise<ItemCardDto>;
  /**
   * X17: the public share page's read. Catalog facts, the newest **public**
   * image and the everyone score — the same answer for every caller,
   * anonymous included. See `share.ts`.
   */
  getShared(ctx: Ctx): Promise<SharedItemDto>;
  /** Called by `ItemOnboardingActor.confirm` and `RecipePhotoJobActor` (§2.1). */
  create(ctx: Ctx, input: CreateItemInput): Promise<ItemDto>;
  /** Creator only; enrichment updates come in as `system`. */
  update(ctx: Ctx, input: UpdateItemInput): Promise<ItemDto>;
  /**
   * The item half of `BarcodeActor.linkItem`, delivered by the outbox
   * (§1.7). Idempotent: setting the code it already has writes nothing.
   */
  setBarcode(ctx: Ctx, input: SetItemBarcodeInput): Promise<ItemDto>;
  /** Verifies the object exists through `FileActor` before writing (§2.1). */
  attachImage(ctx: Ctx, input: AttachItemImageInput): Promise<ItemImageDto>;
  detachImage(ctx: Ctx, imageId: string): Promise<DetachedItemImage>;
  /** Already filtered by `canSeeItemImage` — public, or the viewer's own. */
  images(ctx: Ctx, page: PageArgs): Promise<Page<ItemImageDto>>;
  /**
   * UI parity G15 — one of this item's images by id, if the viewer may see
   * it (`canSeeItemImage`), else `null` — as is an id that is not this item's.
   * What `CellarItem.displayImage` resolves `display_image_id` through.
   */
  image(ctx: Ctx, imageId: string): Promise<ItemImageDto | null>;
  addReview(ctx: Ctx, input: AddItemReviewInput): Promise<ItemReviewDto>;
  updateReview(
    ctx: Ctx,
    reviewId: string,
    input: UpdateItemReviewInput,
  ): Promise<ItemReviewDto>;
  deleteReview(ctx: Ctx, reviewId: string): Promise<DeletedItemReview>;
  reviews(ctx: Ctx, page: PageArgs): Promise<Page<ItemReviewDto>>;
  /** Computed in memory from the loaded reviews; replaces `_aggregate` (§2.1). */
  score(ctx: Ctx): Promise<ItemScoreDto>;
  /**
   * X09: the item page's taste header, "Friends" — the same average as
   * `score`, over the reviews of the viewer's friends only. The friend set is
   * read inside the actor from the viewer's own `friends` rows (as
   * `RankingsActor`'s `FRIENDS` scope is), never accepted from a caller, so
   * no one can average over a social graph they cannot read. The viewer's own
   * review is not in it; no friends (or an anonymous or `system` ctx) is
   * `{ average: null, count: 0 }`.
   */
  friendsScore(ctx: Ctx): Promise<ItemScoreDto>;
  /**
   * F-154 (H-106): the reviews `friendsScore` averages — one per friend,
   * their newest, newest first — paged, for the Friends' ratings sheet. The
   * same friend set, read the same way, so a non-friend's review never
   * appears and the viewer's own is not in it.
   */
  friendsReviews(ctx: Ctx, page: PageArgs): Promise<Page<ItemReviewDto>>;
  /**
   * UI parity G7: the viewer's own newest review of this item, or `null` —
   * the old card's gold star (`user_reviews` aggregate) and the tier-list
   * row's score. Read from the reviews this actor already holds. Anonymous is
   * refused like every other read here (the API answers `null` for it without
   * calling); a `system` ctx, which names nobody, gets `null`.
   */
  myReview(ctx: Ctx): Promise<ItemReviewDto | null>;
  /**
   * X23: `userId`'s newest review of this item, or `null` — a tier list's
   * owner's verdict beside the entry they ranked (`TierListItem.ownerReview`).
   * Reviews are readable by any signed-in viewer (`reviews`), so this is no
   * wider than paging through them; anonymous is refused like every read
   * here.
   */
  reviewBy(ctx: Ctx, userId: string): Promise<ItemReviewDto | null>;
  /**
   * perf-1202 (B5): `card` and `reviewBy(userId)` in one call, with exactly
   * their rules — anonymous is refused, and the review is any signed-in
   * viewer's to read.
   */
  cardWithReviewBy(ctx: Ctx, userId: string): Promise<ItemCardWithReviewDto>;
  linkBrand(ctx: Ctx, input: LinkItemBrandInput): Promise<ItemBrandDto>;
  unlinkBrand(ctx: Ctx, brandId: string): Promise<UnlinkedItemBrand>;
  /** X19 / D8: creator only. See {@link ReplaceItemBrandInput}. */
  replacePrimaryBrand(
    ctx: Ctx,
    input: ReplaceItemBrandInput,
  ): Promise<ItemBrandDto>;
  brands(ctx: Ctx, page: PageArgs): Promise<Page<ItemBrandDto>>;
  /**
   * X19: where this item's label re-read and detail suggestions would run, for
   * its creator; `null` for anyone else. A read — it calls no model.
   */
  correctionSource(ctx: Ctx): Promise<ItemCorrectionSource | null>;
  /**
   * `system`, via the outbox. Idempotent on the outbox row id (§8.4). The
   * payload is forensic — it says in the `outbox` row why the vector was
   * restated — and the method reads none of it.
   */
  regenerateVector(
    ctx: Ctx,
    payload?: RegenerateItemVectorPayload,
  ): Promise<RegenerateVectorResult>;
  /**
   * G32. `system`, via the outbox: embed one of this item's images on its own
   * into `item_image_vectors`, so a search photo can match it. Idempotent —
   * a row already made by the configured model skips before any model call.
   */
  embedImage(
    ctx: Ctx,
    payload: EmbedItemImagePayload,
  ): Promise<EmbedItemImageResult>;
  /**
   * `system`/admin only, via the outbox: the blurred stand-in one of this
   * item's images shows while it loads — a ThumbHash in `item_image.
   * placeholder` (`services/actors/src/lib/image-placeholder.ts`). Idempotent:
   * an image that already has one skips before any download.
   */
  generatePlaceholder(
    ctx: Ctx,
    payload: GenerateItemImagePlaceholderPayload,
  ): Promise<GenerateItemImagePlaceholderResult>;

  /* The seventh key namespace. */
  getGeneric(ctx: Ctx): Promise<GenericItemDto>;
  createGeneric(
    ctx: Ctx,
    input: CreateGenericItemInput,
  ): Promise<GenericItemDto>;
  updateGeneric(
    ctx: Ctx,
    input: UpdateGenericItemInput,
  ): Promise<GenericItemDto>;
  /** L10: where this item was seen, as far as the viewer may see (`SeenAtDto`). */
  seenAt(ctx: Ctx, input: SeenAtInput): Promise<readonly SeenAtDto[]>;
};

/** Only `BottleBatchJobActor` calls these; `system` only (qa2 PR 2). */
export type InternalItemActorInterface = {
  /**
   * Undo of a drink a batch made, if `actorUserId` made it and nothing uses
   * it: no bottle, log, review, list, recipe, menu line or suggestion (D10).
   * `imageId` is the photo the batch gave it, which goes with it.
   */
  takeBackCreated(
    ctx: Ctx,
    input: { readonly actorUserId: string; readonly imageId?: string | null },
  ): Promise<TakeBackCreatedResult>;
};

export const ItemActorDescriptor: ActorDescriptor<
  ItemActorInterface,
  InternalItemActorInterface
> = {
  actorType: "ItemActor",
  category: "entity",
  // Each enqueues `regenerateVector` (an embedding) — `update` only when an
  // embedded field changes, which is counted as always (over-counting is the
  // direction a cost limit may err in).
  methods: {
    get: {},
    card: {},
    getShared: {},
    create: { modelBacked: true },
    update: { modelBacked: true },
    setBarcode: {},
    // Each enqueues `regenerateVector` (an embedding) when the configured
    // embedding takes images — the item's newest image is one of its inputs.
    attachImage: { modelBacked: true },
    detachImage: { modelBacked: true },
    images: {},
    image: {},
    addReview: {},
    updateReview: {},
    deleteReview: {},
    reviews: {},
    score: {},
    friendsScore: {},
    friendsReviews: {},
    myReview: {},
    reviewBy: {},
    cardWithReviewBy: {},
    // Each enqueues `regenerateVector` (N08): the item's brands are part of
    // its embedded text.
    linkBrand: { modelBacked: true },
    unlinkBrand: { modelBacked: true },
    // The same `regenerateVector` as a link or an unlink, once.
    replacePrimaryBrand: { modelBacked: true },
    brands: {},
    correctionSource: {},
    // An embedding through `EmbeddingActor.embedDocument` (90s: up to three
    // label/display image downloads and the model call), plus the turn around
    // it. The outbox waits this long for the delivery (`pairDeliveryTimeoutMs`).
    regenerateVector: { timeoutMs: 100_000 },
    // `EmbeddingActor.embedImage` (60s: one download and the model call) and
    // the turn around it.
    embedImage: { timeoutMs: 70_000 },
    // `FileActor.placeholder` (30s: one object read and a resize), and the
    // turn around it.
    generatePlaceholder: { timeoutMs: 40_000 },
    getGeneric: {},
    createGeneric: {},
    updateGeneric: {},
    seenAt: {},
  },
  internalMethods: {
    takeBackCreated: {},
  },
};

/**
 * `FavoritesCollectionActor(viewerId)` moved to `collections.ts` in **C3**,
 * where it sits with the other eight collection actors and their shared
 * ids-vs-projection rationale (§1.5). A7 declared it here so `me.favorites`
 * could be written before C3 existed; the descriptor and the method signature
 * are unchanged, and both still reach `services/api` through the package index.
 */
export type {} from "./collections.ts";
