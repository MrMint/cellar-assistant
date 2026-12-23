/**
 * `FlavourProfileActor(type:itemId)` — decisions build, part F: one catalogue
 * item's flavour profile, on its type's `FLAVOUR_AXES`, computed once by the
 * decider and read back for the item page.
 *
 * Keyed exactly as `ItemActor` is (`itemActorId`), and it owns one table,
 * `item_flavour_profiles` (L35). Two methods (L32):
 *
 * - **`compute`** — privileged, delivered by the outbox: on item create
 *   (`ItemActor.create` enqueues it beside `regenerateVector`, L22) and from
 *   the manual backfill ({@link enqueueFlavourBackfill}, L44). One `score`
 *   question per axis on the `flavour_profile_decision` meter, as `system`.
 * - **`profile`** — the stored row, at the current lexicon version, in one
 *   query.
 *
 * ## The wrong writes this makes impossible
 *
 * - **Another item's or type's profile.** The item is the actor key; the
 *   payload names only a reason. The upsert's conflict target is this key's
 *   own type column, set to this key's own id.
 * - **A request computing one.** `requirePrivileged` before anything is read.
 * - **A row rewritten at the current lexicon version.** A row already at
 *   {@link FLAVOUR_LEXICON_VERSION} is `skipped` before any model call, and
 *   the upsert itself only overwrites a row from an *older* version — so a
 *   duplicate delivery racing the first cannot rewrite it either.
 *
 * ## Why a separate actor
 *
 * The model call takes ~0.2 s single-flight, ~2.3 s with four in flight
 * (L47). Inside `ItemActor` it would hold every reader of the item for that
 * long, and `no-external-calls.test.ts` forbids it there anyway.
 *
 * Keeps nothing in actor state.
 */
import type {
  ActorCategory,
  Ctx,
  FlavourAxis,
  FlavourComputeOutcome,
  FlavourComputeReason,
  FlavourLevel,
  FlavourProfileActorInterface,
  InternalFlavourProfileActorInterface,
  ItemFlavourProfileDto,
  ItemRef,
  ItemType,
} from "@cellar-assistant/contracts";
import {
  ConflictError,
  FLAVOUR_AXES,
  FLAVOUR_LEXICON_VERSION,
  FlavourProfileActorDescriptor,
  ITEM_TYPES,
  isActorError,
  itemActorId,
  parseItemActorId,
  ValidationError,
} from "@cellar-assistant/contracts";
import {
  brands as brandsTable,
  itemBrands,
  itemFlavourProfiles,
  itemImage,
} from "@cellar-assistant/db";
import { and, eq, inArray, sql } from "@cellar-assistant/db/orm";
import type { ActorId, DaprClient } from "@dapr/dapr";
import { ActorBase } from "../lib/actor-base.ts";
import type {
  DecisionBlock,
  DecisionQuestion,
  MeteredDecider,
} from "../lib/ai/decider-types.ts";
import { detectImageMime } from "../lib/ai/image-mime.ts";
import { daprImageLoader, type ImageLoader } from "../lib/ai/images.ts";
import type { DbOrTx } from "../lib/db.ts";
import { actorDb } from "../lib/db.ts";
import { getFlavourProfileDecider } from "../lib/decisions.ts";
import { requirePrivileged, requireSignedIn } from "../lib/guards.ts";
import { ARCS } from "../lib/item-arcs.ts";
import { embeddingTextFor, ITEM_TABLES } from "../lib/item-bindings.ts";
import { enqueueOutboxOnce } from "../lib/outbox.ts";
import { OUTBOX_TARGETS } from "../lib/outbox-targets.ts";

/**
 * The null floor (L47): an axis whose most probable level has probability
 * below this (`probabilities[value] < 0.4`, L45) is stored as `null` — the
 * item is not known well enough to say.
 *
 * P11 measured it (`services/actors/src/eval/models/README.md`, "2026-12-07:
 * wave-2 gate probes"): at 0.5, lagers and bourbons came out all null, so the
 * style-direction check could not even be computed; at 0.4 all four
 * coherence checks pass — direction right, IBU ρ 0.92 over 18 beers, repeats
 * agree on 100% of axes, and fictional items are null on 89.5% of axes.
 *
 * Re-tuned to 0.5 for `gemini-decision-2` (2026-12-15, same README): its
 * probabilities use the whole 0–1 range, and at 0.4 it filled 27% of an
 * invented tea's axes (20% of a fictional drink's). At 0.5 every P11 check
 * passes on both beer/spirit/coffee and tea, invented items stay 97% null,
 * and real catalogue items are null on 28% of axes (decision-1 at 0.4: 22%).
 */
export const FLAVOUR_NULL_FLOOR = 0.5;

/** The decision's image budget: a front label read at low resolution. */
const LABEL_RESOLUTION = "low" as const;

const PROFILES = ARCS.itemFlavourProfiles;
const IMAGES = ARCS.itemImage;
const BRANDS = ARCS.itemBrands;

/** Stored shape of `item_flavour_profiles.axes`. */
export type StoredFlavourAxes = Readonly<
  Record<string, { readonly level: FlavourLevel | null; readonly p: number }>
>;

/**
 * One `score` question per axis, worded as P11 measured it
 * (`eval/models/p11-flavour-profile.ts`). An axis's decider wording
 * (`prompt`/`promptLevels`, tea's in lexicon v2, L48) replaces its display
 * `label` and `levels`; the answer still maps to the axis id and level index.
 */
export const flavourQuestions = (
  type: ItemType,
): Record<string, DecisionQuestion> =>
  Object.fromEntries(
    FLAVOUR_AXES[type].map((axis) => [
      axis.id,
      {
        type: "score",
        instructions:
          `${axis.prompt ?? axis.label} of this ${type.toLowerCase()}, as it usually tastes. ` +
          "Answer from what is known about this product or its style; if you " +
          "do not know this product and nothing here tells you, spread your answer.",
        levels: [...(axis.promptLevels ?? axis.levels)],
      } satisfies DecisionQuestion,
    ]),
  );

/**
 * One axis's stored value from its answer: the argmax level (ties already
 * went low, L45) and its probability, `null` below {@link FLAVOUR_NULL_FLOOR}.
 * Throws on an answer that is not a `score` over this axis's five levels —
 * a malformed response fails the delivery rather than storing a guess.
 */
export const storedAxisOf = (
  axis: FlavourAxis,
  answer: unknown,
): { level: FlavourLevel | null; p: number } => {
  const a = answer as
    | {
        type?: unknown;
        value?: unknown;
        probabilities?: unknown;
      }
    | undefined;
  if (
    a?.type !== "score" ||
    typeof a.value !== "number" ||
    !Number.isInteger(a.value) ||
    a.value < 0 ||
    a.value >= axis.levels.length ||
    !Array.isArray(a.probabilities)
  ) {
    throw new ConflictError(
      `flavour_profile_decision answered axis "${axis.id}" with something ` +
        "that is not a score over its five levels",
    );
  }
  const p = Number(a.probabilities[a.value]);
  if (!Number.isFinite(p)) {
    throw new ConflictError(
      `flavour_profile_decision gave axis "${axis.id}" no probability for its level`,
    );
  }
  return {
    level: p < FLAVOUR_NULL_FLOOR ? null : (a.value as FlavourLevel),
    p: Math.round(p * 1000) / 1000,
  };
};

/** The DTO for a stored row, in `FLAVOUR_AXES` order. */
export const flavourProfileDto = (
  type: ItemType,
  axes: StoredFlavourAxes,
  lexiconVersion: number,
): ItemFlavourProfileDto => ({
  axes: FLAVOUR_AXES[type].map((axis) => ({
    axis: axis.id,
    level: axes[axis.id]?.level ?? null,
  })),
  lexiconVersion,
});

const isForeignKeyViolation = (error: unknown): boolean => {
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  return (
    typeof cause === "object" &&
    cause !== null &&
    "code" in cause &&
    cause.code === "23503"
  );
};

export class FlavourProfileActor
  extends ActorBase
  implements FlavourProfileActorInterface, InternalFlavourProfileActorInterface
{
  static readonly category: ActorCategory =
    FlavourProfileActorDescriptor.category;

  readonly #decider: () => MeteredDecider;
  readonly #loadImages: ImageLoader;

  constructor(
    daprClient: DaprClient,
    id: ActorId,
    db: DbOrTx = actorDb(),
    // The getter, not its value: `installAI()` replaces the decider at boot,
    // after Dapr may already have built this actor.
    decider: () => MeteredDecider = getFlavourProfileDecider,
    loadImages: ImageLoader = daprImageLoader,
  ) {
    super(daprClient, id, db);
    this.#decider = decider;
    this.#loadImages = loadImages;
  }

  /** The item this actor is, or `ValidationError` for any other key. */
  #ref(): ItemRef {
    const ref = parseItemActorId(this.key);
    if (ref === null) {
      throw new ValidationError(
        `${this.key} is not an item key; FlavourProfileActor is keyed type:itemId`,
      );
    }
    return ref;
  }

  async profile(ctx: Ctx): Promise<ItemFlavourProfileDto | null> {
    requireSignedIn(ctx, "see an item's flavour");
    const ref = this.#ref();
    const [row] = await this.db
      .select({
        axes: itemFlavourProfiles.axes,
        lexiconVersion: itemFlavourProfiles.lexiconVersion,
      })
      .from(itemFlavourProfiles)
      .where(PROFILES.where(ref))
      .limit(1);
    // A profile from an older lexicon names axes the lexicon may no longer
    // have; the backfill replaces it, and until then there is none to show.
    if (row === undefined || row.lexiconVersion !== FLAVOUR_LEXICON_VERSION) {
      return null;
    }
    return flavourProfileDto(
      ref.type,
      row.axes as StoredFlavourAxes,
      row.lexiconVersion,
    );
  }

  async compute(
    ctx: Ctx,
    _payload: { readonly reason: FlavourComputeReason },
  ): Promise<FlavourComputeOutcome> {
    requirePrivileged(
      ctx,
      "FlavourProfileActor.compute is delivered by the outbox; a request may " +
        "never call it directly",
    );
    const ref = this.#ref();
    const axes = FLAVOUR_AXES[ref.type];
    if (axes.length === 0) return { status: "skipped", reason: "no-lexicon" };

    const [existing] = await this.db
      .select({ lexiconVersion: itemFlavourProfiles.lexiconVersion })
      .from(itemFlavourProfiles)
      .where(PROFILES.where(ref))
      .limit(1);
    if (
      existing !== undefined &&
      existing.lexiconVersion >= FLAVOUR_LEXICON_VERSION
    ) {
      return { status: "skipped", reason: "current" };
    }

    const subject = await this.#subject(ctx, ref);
    if (subject === null) return { status: "skipped", reason: "gone" };

    let response: Awaited<ReturnType<ReturnType<MeteredDecider>["decide"]>>;
    try {
      response = await this.#decider()(ctx).decide({
        input: subject,
        questions: flavourQuestions(ref.type),
      });
    } catch (error) {
      if (isActorError(error) && error.reason === "AI_UNCONFIGURED") {
        // L5: unconfigured is not failure. No retry can install a key; the
        // backfill picks the item up once one is set.
        return { status: "unconfigured" };
      }
      throw error;
    }

    const stored: Record<string, { level: FlavourLevel | null; p: number }> =
      {};
    for (const axis of axes) {
      stored[axis.id] = storedAxisOf(axis, response.answers[axis.id]);
    }

    const column = PROFILES.columns[ref.type];
    const written = await this.tx(async (tx) => {
      await tx
        .insert(itemFlavourProfiles)
        .values({
          ...PROFILES.values(ref),
          axes: stored,
          lexiconVersion: FLAVOUR_LEXICON_VERSION,
          model: response.model,
        })
        .onConflictDoUpdate({
          target: column,
          set: {
            axes: stored,
            lexiconVersion: FLAVOUR_LEXICON_VERSION,
            model: response.model,
            computedAt: sql`now()`,
          },
          // Only ever replaces a row from an older lexicon: a concurrent
          // delivery that lost the race writes nothing.
          setWhere: sql`${itemFlavourProfiles.lexiconVersion} < ${FLAVOUR_LEXICON_VERSION}`,
        });
      return true;
    }).catch((error: unknown) => {
      // B8: a batch's Undo deleted the item while the model was asked.
      if (isForeignKeyViolation(error)) return false;
      throw error;
    });
    if (!written) return { status: "skipped", reason: "gone" };

    return {
      status: "computed",
      axes: axes.length,
      nulls: Object.values(stored).filter((axis) => axis.level === null).length,
      model: response.model,
    };
  }

  /**
   * What the decider reads: the item's name, type, brands, closed attributes
   * and description, as `embeddingTextFor` already renders them for search,
   * plus its newest public photo — the front label, usually — at low
   * resolution. `null` when the item is gone.
   *
   * A photo that cannot be loaded is left out with a warning rather than
   * failing the delivery: the text alone is what P11 measured, and a missing
   * object in storage would otherwise dead-letter the item forever.
   */
  async #subject(
    ctx: Ctx,
    ref: ItemRef,
  ): Promise<readonly DecisionBlock[] | null> {
    const table = ITEM_TABLES[ref.type];
    const [row] = await this.db
      .select()
      .from(table)
      .where(eq(table.id, ref.id))
      .limit(1);
    if (row === undefined) return null;

    const [links, images] = await Promise.all([
      this.db
        .select({
          brandId: itemBrands.brandId,
          isPrimary: itemBrands.isPrimary,
        })
        .from(itemBrands)
        .where(BRANDS.where(ref)),
      this.db
        .select({ fileId: itemImage.fileId })
        .from(itemImage)
        .where(and(IMAGES.where(ref), eq(itemImage.isPublic, true)))
        .orderBy(sql`${itemImage.createdAt} desc, ${itemImage.id} desc`)
        .limit(1),
    ]);
    const brandNames =
      links.length === 0
        ? []
        : await this.db
            .select({ id: brandsTable.id, name: brandsTable.name })
            .from(brandsTable)
            .where(
              inArray(
                brandsTable.id,
                links.map((link) => link.brandId),
              ),
            );
    const nameOf = new Map(brandNames.map((b) => [b.id, b.name]));
    const brands = [...links]
      .sort(
        (a, b) => Number(b.isPrimary === true) - Number(a.isPrimary === true),
      )
      .flatMap((link) => {
        const name = nameOf.get(link.brandId);
        return name === undefined ? [] : [name];
      });

    const blocks: DecisionBlock[] = [
      { kind: "text", text: embeddingTextFor(ref, row, brands) },
    ];
    const fileId = images[0]?.fileId;
    if (fileId !== undefined) {
      try {
        const [bytes] = await this.#loadImages(ctx, [fileId]);
        const mimeType = bytes === undefined ? null : detectImageMime(bytes);
        if (bytes !== undefined && mimeType !== null) {
          blocks.push({
            kind: "image",
            bytes,
            mimeType,
            resolution: LABEL_RESOLUTION,
          });
        }
      } catch (error) {
        console.warn(
          `[FlavourProfileActor] ${this.key}: photo ${fileId} left out — ` +
            (error instanceof Error ? error.message : String(error)),
        );
      }
    }
    return blocks;
  }
}

/* -------------------------------------------------------------------------- */
/* The backfill (F.4, L44)                                                     */
/* -------------------------------------------------------------------------- */

/**
 * `gemini-decision-2` bills input only, $0.10 per million tokens
 * (`AI_MODEL_PRICES`, `budget-actor.ts`). An item's text is a few hundred
 * characters; the questions are what `flavourQuestions` sends.
 */
const DECISION_USD_PER_TOKEN = 0.1 / 1_000_000;
/** Generous for one item's `embeddingTextFor` line. */
const SUBJECT_TEXT_TOKENS = 200;
/** `DECISION_IMAGE_TOKENS.low` (`lib/ai/budget.ts`). */
const LOW_IMAGE_TOKENS = 280;

/** The estimated cost of one item's `compute`, in dollars. */
export const estimateProfileUsd = (
  type: ItemType,
  hasImage: boolean,
): number => {
  let chars = 0;
  for (const [key, question] of Object.entries(flavourQuestions(type))) {
    chars += key.length + question.instructions.length;
    if (question.type === "score") {
      for (const level of question.levels) chars += level.length;
    }
  }
  const tokens =
    Math.ceil(chars / 3) +
    SUBJECT_TEXT_TOKENS +
    (hasImage ? LOW_IMAGE_TOKENS : 0);
  return tokens * DECISION_USD_PER_TOKEN;
};

export type FlavourBackfillOptions = {
  /** At most this many items scheduled (default: every stale item). */
  readonly limit?: number;
  /** Stop scheduling before the estimated spend would pass this. */
  readonly maxUsd?: number;
  /** Count and estimate only; enqueue nothing. */
  readonly dryRun?: boolean;
  /** Spacing between deliveries, so the backfill never bursts (default 2 s). */
  readonly intervalMs?: number;
};

export type FlavourBackfillResult = {
  /** Items with no profile, or one from an older lexicon. */
  readonly stale: number;
  readonly staleByType: Readonly<Partial<Record<ItemType, number>>>;
  /** Items scheduled — or, on a dry run, that would be. */
  readonly scheduled: number;
  readonly estimatedUsd: number;
  /** Why scheduling stopped before `stale`, if it did. */
  readonly stoppedBy: "limit" | "max-usd" | null;
  readonly dryRun: boolean;
};

export const FLAVOUR_BACKFILL_INTERVAL_MS = 2_000;

/**
 * Enqueues `FlavourProfileActor.compute` for every catalogue item with no
 * profile at the current lexicon version — idempotent: an item already at it
 * is never counted, and an item with a `compute` already pending is not
 * queued twice (`enqueueOutboxOnce`). Deliveries are spaced `intervalMs`
 * apart through `run_after`, so the outbox drains them at a bounded rate and
 * nothing runs inline. Runs as `system`: only the seam's global $ cap
 * applies (L28), and `--max-usd` stops it short of that.
 */
export const enqueueFlavourBackfill = async (
  db: DbOrTx,
  options: FlavourBackfillOptions = {},
): Promise<FlavourBackfillResult> => {
  const limit = options.limit ?? Number.POSITIVE_INFINITY;
  const maxUsd = options.maxUsd ?? Number.POSITIVE_INFINITY;
  const dryRun = options.dryRun === true;
  const interval = options.intervalMs ?? FLAVOUR_BACKFILL_INTERVAL_MS;

  const candidates: { ref: ItemRef; hasImage: boolean }[] = [];
  const staleByType: Partial<Record<ItemType, number>> = {};
  for (const type of ITEM_TYPES) {
    if (FLAVOUR_AXES[type].length === 0) continue;
    const table = ITEM_TABLES[type];
    const { rows } = await db.execute<{ id: string; has_image: boolean }>(sql`
      select i.id::text as id,
             exists (
               select 1 from public.item_image im
               where ${IMAGES.column(type, "im")} = i.id and im.is_public
             ) as has_image
      from ${table} i
      where not exists (
        select 1 from public.item_flavour_profiles p
        where ${PROFILES.column(type, "p")} = i.id
          and p.lexicon_version >= ${FLAVOUR_LEXICON_VERSION}
      )
      order by i.created_at asc, i.id asc`);
    staleByType[type] = rows.length;
    for (const row of rows) {
      candidates.push({ ref: { type, id: row.id }, hasImage: row.has_image });
    }
  }

  let scheduled = 0;
  let estimatedUsd = 0;
  let stoppedBy: FlavourBackfillResult["stoppedBy"] = null;
  for (const { ref, hasImage } of candidates) {
    if (scheduled >= limit) {
      stoppedBy = "limit";
      break;
    }
    const cost = estimateProfileUsd(ref.type, hasImage);
    if (estimatedUsd + cost > maxUsd) {
      stoppedBy = "max-usd";
      break;
    }
    if (!dryRun) {
      await enqueueOutboxOnce(
        db,
        OUTBOX_TARGETS["FlavourProfileActor.compute"],
        {
          targetId: itemActorId(ref),
          payload: { reason: "backfill" },
          delayMs: scheduled * interval,
        },
      );
    }
    scheduled += 1;
    estimatedUsd += cost;
  }

  return {
    stale: candidates.length,
    staleByType,
    scheduled,
    estimatedUsd: Math.round(estimatedUsd * 1e6) / 1e6,
    stoppedBy,
    dryRun,
  };
};
