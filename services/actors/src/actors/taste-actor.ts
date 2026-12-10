/**
 * `TasteActor(viewerId)` — L03's taste profile and friend agreement.
 *
 * A read-only view actor (writes nothing, caches nothing between turns),
 * keyed by the viewer and refusing any other caller on every turn, like
 * `ViewerCollectionActorBase`. Everything it answers is computed by the pure
 * rules in `../lib/taste-agreement.ts` from rows this module loads.
 *
 * ## Whose ratings count, and how privacy is applied
 *
 * A person's rating of an item is their **newest score for it**, from either
 * of the two places a score is written: an `item_reviews` row, or a drink-log
 * entry (`check_ins.score`). They are filtered by the existing policy, never by
 * a rule of this module's:
 *
 * - `item_reviews` are readable by every signed-in viewer
 *   (`ItemActor.reviews`; e4-decisions §"public_item_reviews"), so they count
 *   for anyone the viewer may see at all.
 * - a drink-log score is what `canSeeCheckInDetails` guards (the drinker,
 *   a companion, a friend of the drinker), so another person's log scores
 *   count only through `canSeeCheckInDetailsSql` — the same rule as SQL. A
 *   stranger's private log never reaches the count.
 * - who you may compare with at all is `canSeeProfile`. A malformed id, a
 *   user who does not exist and one the policy hides all answer with the same
 *   `NotFound(PROFILE_NOT_SHARED)` as `UserActor` (L6, D24).
 *
 * ## The model only phrases (L4)
 *
 * The archetype is deterministic. A {@link TastePhraser} may turn it into one
 * sentence; it is never called on thin data (no archetype), it may abstain,
 * and any answer that is not grounded in the facts it was given is dropped for
 * the plain line. `installAI` installs `providerTastePhraser` behind the
 * metered `taste_phrase` seam (H-10, L47); with `AI_PROVIDER` unset the seam
 * stays at {@link unconfiguredTastePhraser}, which throws, and a throw — like a
 * budget refusal or an abstention — leaves the deterministic line.
 */
import { createHash } from "node:crypto";
import type {
  ActorCategory,
  Ctx,
  FlavourLevel,
  ItemType,
  PersonFlavourProfileDto,
  TasteActorInterface,
  TasteAgreementDto,
  TasteArchetypeDto,
  TasteCompareInput,
  TasteCompareRowDto,
  TasteProfileDto,
  TasteTypeCountDto,
} from "@cellar-assistant/contracts";
import {
  AGREEMENT_MIN_SHARED,
  ConflictError,
  FLAVOUR_LEXICON_VERSION,
  ForbiddenError,
  ITEM_TYPES,
  isItemType,
  NotFoundError,
  PROFILE_NOT_SHARED,
  TasteActorDescriptor,
  ValidationError,
} from "@cellar-assistant/contracts";
import { type SQL, sql } from "@cellar-assistant/db/orm";
import { bypassesPolicy, canSeeProfile } from "@cellar-assistant/policy";
import type { ActorId, DaprClient } from "@dapr/dapr";
import { handleForId, isEmailShaped } from "../auth/display-name.ts";
import { ActorBase } from "../lib/actor-base.ts";
import { bool, parseModelJson, str } from "../lib/ai/json.ts";
import type { JsonSchema, ProviderFor } from "../lib/ai/types.ts";
import { canSeeCheckInDetailsSql } from "../lib/check-in-visibility.ts";
import { uuidArray } from "../lib/collection-sql.ts";
import { actorDb, type DbOrTx } from "../lib/db.ts";
import { requireSignedIn } from "../lib/guards.ts";
import { ARCS } from "../lib/item-arcs.ts";
import {
  agreementOf,
  archetypeOf,
  fallbackLine,
  type TasteRating,
  typeCounts,
} from "../lib/taste-agreement.ts";
import { type FlavourAxesLevels, flavourLeanOf } from "../lib/taste-flavour.ts";
import { isUuid } from "../lib/uuid.ts";
import { friendIdsOf, friendshipsOf } from "../lib/visibility.ts";
import {
  type VisibilityScope,
  visibilityScope,
} from "../lib/visibility-sql.ts";

/* -------------------------------------------------------------------------- */
/* The phrasing seam                                                           */
/* -------------------------------------------------------------------------- */

export type TastePhraseInput = {
  readonly ratingCount: number;
  readonly types: readonly TasteTypeCountDto[];
  readonly archetype: TasteArchetypeDto;
};

/** One sentence, or `null` to abstain. Never called on thin data. */
export type TastePhraser = (
  ctx: Ctx,
  input: TastePhraseInput,
) => Promise<string | null>;

/** A phraser that always abstains. Tests inject it; production never does. */
export const noTastePhraser: TastePhraser = async () => null;

/**
 * The seam's default before `installAI` fills it: loud, like every other
 * seam's (`no-silent-fallback.test.ts`). `TasteActor.profile` treats the throw
 * as an abstention, so the page still answers with the deterministic line.
 */
export const unconfiguredTastePhraser: TastePhraser = async () => {
  throw new ConflictError(
    "TasteActor.profile has no AI provider wired for taste_phrase: " +
      "AI_PROVIDER is unset, so `installAI()` installed nothing at boot. See " +
      "services/actors/README.md · Local AI.",
    "AI_UNCONFIGURED",
  );
};

/**
 * The installed phraser. A registry rather than a wider constructor for the
 * reason `setInsightsGenerator` gives: Dapr builds an actor from
 * `(daprClient, id)` alone.
 */
let installedTastePhraser: TastePhraser = unconfiguredTastePhraser;

export const setTastePhraser = (next: TastePhraser): void => {
  installedTastePhraser = next;
};

export const tastePhraser = (): TastePhraser => installedTastePhraser;

/**
 * Property order is generation order: the model first says whether the facts
 * support a line at all, and only then writes it (L4, the abstention pattern
 * `providerFlavourTags` uses).
 */
export const TASTE_PHRASE_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    factsSupportALine: {
      type: "boolean",
      description:
        "false when the facts are too few or too mixed to say anything true",
    },
    line: {
      type: "string",
      nullable: true,
      description:
        "one sentence, at most 30 words, naming only styles from the facts; no numbers",
    },
  },
  required: ["factsSupportALine", "line"],
};

export const tastePhrasePrompt = (input: TastePhraseInput): string => {
  const style = (s: { label: string; type: ItemType }) =>
    `${s.label} (${s.type.toLowerCase()})`;
  return [
    "You describe a person's drinks taste in one plain sentence, from facts",
    "computed from their own ratings. Use only the facts. Do not invent styles,",
    "regions or flavours, and do not write any number. If the facts do not",
    "support a sentence, set factsSupportALine to false and line to null.",
    "",
    `Archetype: ${input.archetype.title}`,
    `Rated highest: ${input.archetype.loves.map(style).join("; ") || "none"}`,
    `Rated lowest: ${input.archetype.lessKeen.map(style).join("; ") || "none"}`,
    `Types rated: ${input.types.map((t) => t.type.toLowerCase()).join(", ")}`,
  ].join("\n");
};

/**
 * Grounding: a line must name at least one of the styles it was given and
 * carry no digits (no invented numbers, L4). Anything else is dropped.
 */
export const groundTasteLine = (
  line: string,
  input: TastePhraseInput,
): string | null => {
  if (/\d/.test(line) || line.length > 240) return null;
  const lower = line.toLowerCase();
  const named = [...input.archetype.loves, ...input.archetype.lessKeen].some(
    (style) => lower.includes(style.label.toLowerCase()),
  );
  return named ? line : null;
};

/** What the `taste_phrase` seam installs (H-10): one "low" call, abstain first. */
export const providerTastePhraser =
  (provider: ProviderFor): TastePhraser =>
  async (ctx, input) => {
    const response = await provider(ctx).generateContent(
      { prompt: tastePhrasePrompt(input), schema: TASTE_PHRASE_SCHEMA },
      "low",
    );
    const parsed = parseModelJson(response.content, "taste phrase");
    const supports = bool(parsed.factsSupportALine);
    if (supports === null) {
      throw new ConflictError(
        "the model's taste phrase answer has no factsSupportALine",
      );
    }
    if (!supports) return null;
    const line = str(parsed.line);
    return line === null ? null : groundTasteLine(line, input);
  };

/* -------------------------------------------------------------------------- */
/* Rows                                                                        */
/* -------------------------------------------------------------------------- */

const REVIEWS = ARCS.itemReviews;
const CHECK_INS = ARCS.checkIns;
const FLAVOUR_PROFILES = ARCS.itemFlavourProfiles;

/**
 * Part F.5: the current-lexicon flavour profiles of the items in `ratings`,
 * keyed `TYPE:itemId`, in ONE read — each type's ids against its own indexed
 * column, never a query per item or per axis.
 */
const flavourProfilesOf = async (
  db: DbOrTx,
  ratings: readonly TasteRating[],
): Promise<Map<string, FlavourAxesLevels>> => {
  const out = new Map<string, FlavourAxesLevels>();
  const clauses: SQL[] = [];
  for (const type of ITEM_TYPES) {
    const ids = ratings.filter((r) => r.type === type).map((r) => r.itemId);
    if (ids.length === 0) continue;
    clauses.push(
      sql`${FLAVOUR_PROFILES.column(type, "p")} = any(${uuidArray(ids, "itemId")})`,
    );
  }
  if (clauses.length === 0) return out;
  const { rows } = await db.execute<{
    type: string | null;
    item_id: string | null;
    axes: Record<string, { level: FlavourLevel | null } | undefined>;
  }>(sql`
    select ${FLAVOUR_PROFILES.typeExpr("p")} as type,
           ${FLAVOUR_PROFILES.idExpr("p")}::text as item_id,
           p.axes
    from public.item_flavour_profiles p
    where p.lexicon_version = ${FLAVOUR_LEXICON_VERSION}
      and (${sql.join(clauses, sql` or `)})`);
  for (const row of rows) {
    if (row.type === null || row.item_id === null) continue;
    out.set(
      `${row.type}:${row.item_id}`,
      Object.fromEntries(
        Object.entries(row.axes).map(([axis, value]) => [
          axis,
          value?.level ?? null,
        ]),
      ),
    );
  }
  return out;
};

/** The style value each type's archetype groups by. */
const STYLE_OF: Readonly<Record<ItemType, (id: SQL) => SQL>> = {
  WINE: (id) =>
    sql`(select coalesce(w.variety, w.style) from public.wines w where w.id = ${id})`,
  BEER: (id) => sql`(select b.style from public.beers b where b.id = ${id})`,
  SPIRIT: (id) =>
    sql`(select coalesce(s.style, s.type) from public.spirits s where s.id = ${id})`,
  COFFEE: (id) =>
    sql`(select c.process::text from public.coffees c where c.id = ${id})`,
  SAKE: (id) =>
    sql`(select coalesce(k.category, k.type) from public.sakes k where k.id = ${id})`,
  TEA: (id) => sql`(select t.category from public.teas t where t.id = ${id})`,
};

const styleCase = (): SQL =>
  sql`case n.type ${sql.join(
    (Object.keys(STYLE_OF) as ItemType[]).map(
      (type) => sql`when ${type} then ${STYLE_OF[type](sql`n.item_id`)}`,
    ),
    sql` `,
  )} end`;

type RatingRow = {
  readonly user_id: string;
  readonly type: string;
  readonly item_id: string;
  readonly score: number | string;
  readonly style: string | null;
};

/**
 * Each of `subjects`' newest score per item, as `scope` may see it, in ONE
 * read (CB-3): a viewer with hundreds of friends costs one query, not one
 * per friend. Reviews count for every signed-in viewer; drink-log scores
 * only where `canSeeCheckInDetails` admits them. Every subject is in the
 * map, with `[]` when they have rated nothing `scope` may see.
 */
export const ratingsOfMany = async (
  db: DbOrTx,
  scope: VisibilityScope,
  subjects: readonly string[],
): Promise<Map<string, TasteRating[]>> => {
  const out = new Map<string, TasteRating[]>(
    subjects.map((subject) => [subject, []]),
  );
  if (scope.kind === "nothing" || subjects.length === 0) return out;
  const ids = uuidArray(subjects, "userId");
  const { rows } = await db.execute<RatingRow>(sql`
    with raw as (
      select r.user_id, ${REVIEWS.typeExpr("r")} as type,
             ${REVIEWS.idExpr("r")} as item_id,
             r.score::float8 as score, r.updated_at as at
      from public.item_reviews r
      where r.user_id = any(${ids})
      union all
      select ci.user_id, ${CHECK_INS.typeExpr("ci")}, ${CHECK_INS.idExpr("ci")},
             ci.score::float8, ci.created_at
      from public.check_ins ci
      where ci.user_id = any(${ids})
        and ci.score is not null
        and ${canSeeCheckInDetailsSql(scope, "ci")}
    ), newest as (
      select distinct on (user_id, type, item_id) user_id, type, item_id, score
      from raw
      where type is not null and item_id is not null
      order by user_id, type, item_id, at desc nulls last
    )
    select n.user_id::text as user_id, n.type, n.item_id::text as item_id,
           n.score, ${styleCase()} as style
    from newest n
    order by n.user_id, n.type, n.item_id`);
  for (const row of rows) {
    const score = Number(row.score);
    if (!isItemType(row.type) || !Number.isFinite(score)) continue;
    out
      .get(row.user_id)
      ?.push({ type: row.type, itemId: row.item_id, score, style: row.style });
  }
  return out;
};

/** `subject`'s newest score per item, as `scope` may see it. */
export const ratingsOf = async (
  db: DbOrTx,
  scope: VisibilityScope,
  subject: string,
): Promise<TasteRating[]> =>
  (await ratingsOfMany(db, scope, [subject])).get(subject) ?? [];

type UserRow = {
  readonly id: string;
  readonly name: string;
  readonly image: string | null;
};

const displayName = (row: UserRow): string =>
  row.name.trim() === "" || isEmailShaped(row.name)
    ? handleForId(row.id)
    : row.name;

/** One friend's agreement row: the counts, never their ratings. */
const agreementRow = (
  mine: readonly TasteRating[],
  theirs: readonly TasteRating[],
  other: UserRow,
): TasteAgreementDto => {
  const agreement = agreementOf(mine, theirs);
  return {
    userId: other.id,
    name: displayName(other),
    avatarUrl: other.image === null || other.image === "" ? null : other.image,
    shared: agreement.shared,
    agreed: agreement.agreed,
    byType: agreement.byType,
  };
};

/** Each item's name, keyed `TYPE:id`, in one read over the six tables. */
const NAME_TABLE: Readonly<Record<ItemType, string>> = {
  WINE: "wines",
  BEER: "beers",
  SPIRIT: "spirits",
  COFFEE: "coffees",
  SAKE: "sakes",
  TEA: "teas",
};

const ratingKey = (type: ItemType, itemId: string): string =>
  `${type}:${itemId}`;

/**
 * MC-compare rows from two people's ratings: the items both rated, the
 * biggest difference first, then by name, then by id so the order is total.
 */
export const compareRows = (
  mine: readonly TasteRating[],
  theirs: readonly TasteRating[],
  names: ReadonlyMap<string, string>,
  itemType: ItemType | null,
): TasteCompareRowDto[] => {
  const theirScore = new Map(
    theirs.map((rating) => [ratingKey(rating.type, rating.itemId), rating]),
  );
  const rows: TasteCompareRowDto[] = [];
  for (const rating of mine) {
    if (itemType !== null && rating.type !== itemType) continue;
    const key = ratingKey(rating.type, rating.itemId);
    const other = theirScore.get(key);
    const name = names.get(key);
    if (other === undefined || name === undefined) continue;
    rows.push({
      item: { type: rating.type, id: rating.itemId },
      name,
      myScore: rating.score,
      theirScore: other.score,
    });
  }
  return rows.sort(
    (a, b) =>
      Math.abs(b.myScore - b.theirScore) - Math.abs(a.myScore - a.theirScore) ||
      a.name.localeCompare(b.name) ||
      a.item.id.localeCompare(b.item.id),
  );
};

/* -------------------------------------------------------------------------- */
/* The actor                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * perf-1202: how long `profile` waits on the phrasing before it answers the
 * plain line. The phrasing goes on past it, and its answer is held for the
 * next call with the same inputs.
 */
export const TASTE_PHRASE_DEADLINE_MS = 400;

/** What the phrased line depends on, as one key (rating count, types, archetype). */
const phraseKeyOf = (input: TastePhraseInput): string =>
  createHash("sha256").update(JSON.stringify(input)).digest("hex");

/** `flight`'s answer, or `null` once `ms` has passed without one. */
const withinDeadline = async (
  flight: Promise<string | null>,
  ms: number,
): Promise<string | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([flight, late]);
  } finally {
    clearTimeout(timer);
  }
};

export class TasteActor extends ActorBase implements TasteActorInterface {
  static readonly category: ActorCategory = TasteActorDescriptor.category;

  readonly #phraser: TastePhraser;
  readonly #deadlineMs: number;

  /**
   * perf-1202: the last phrased line, keyed by its inputs. Actor state, so
   * it lives with this viewer's activation (L1); a change in what was rated
   * changes the key and the line is phrased again. A failed phrasing is an
   * abstention and is never held.
   */
  #phrased: { readonly key: string; readonly line: string } | null = null;

  /**
   * perf-1202 (m4): the phrasing running for each input key, so a call that
   * misses while one is out joins it rather than starting another.
   */
  readonly #inFlight = new Map<string, Promise<string | null>>();

  /**
   * perf-1202 (F-6): the input key the last call asked about. A phrasing that
   * lands late for older inputs must not overwrite the line held for newer
   * ones, so a flight stores its line only while its key is still this one,
   * or while nothing is held at all.
   */
  #latestKey: string | null = null;

  constructor(
    daprClient: DaprClient,
    id: ActorId,
    db: DbOrTx = actorDb(),
    phraser: TastePhraser = tastePhraser(),
    deadlineMs: number = TASTE_PHRASE_DEADLINE_MS,
  ) {
    super(daprClient, id, db);
    this.#phraser = phraser;
    this.#deadlineMs = deadlineMs;
  }

  /**
   * The phrased line for `input`: held, or phrased within the deadline, or
   * `null` (the caller answers the plain line). A phrasing that misses the
   * deadline keeps going and is held when it lands.
   */
  async #phraseLine(ctx: Ctx, input: TastePhraseInput): Promise<string | null> {
    const key = phraseKeyOf(input);
    this.#latestKey = key;
    if (this.#phrased?.key === key) return this.#phrased.line;
    let flight = this.#inFlight.get(key);
    if (flight === undefined) {
      flight = this.#phraser(ctx, input)
        // A failed phrasing (no provider, an exhausted budget, an ungrounded
        // or malformed answer) is an abstention: the deterministic line
        // stands, the page says nothing about AI, and nothing is held.
        .catch(() => null)
        .then((line) => {
          if (
            line !== null &&
            (this.#latestKey === key || this.#phrased === null)
          ) {
            this.#phrased = { key, line };
          }
          return line;
        })
        .finally(() => {
          this.#inFlight.delete(key);
        });
      this.#inFlight.set(key, flight);
    }
    return await withinDeadline(flight, this.#deadlineMs);
  }

  /** Keyed by the viewer is not authorised as the viewer (C2): every turn. */
  #requireKey(ctx: Ctx, what: string): string {
    requireSignedIn(ctx, what);
    const viewer = ctx.viewerId;
    if (viewer !== null && viewer === this.key) return viewer;
    throw new ForbiddenError(
      `TasteActor(${this.key}) may only be called by that viewer`,
    );
  }

  async profile(ctx: Ctx): Promise<TasteProfileDto> {
    const viewer = this.#requireKey(ctx, "see your taste profile");
    const ratings = await ratingsOf(
      this.db,
      await visibilityScope(this.db, ctx),
      viewer,
    );
    const types = typeCounts(ratings);
    const archetype = archetypeOf(ratings);
    const plain = fallbackLine(ratings.length, archetype, types.length);
    const flavour: PersonFlavourProfileDto | null = flavourLeanOf(
      ratings,
      await flavourProfilesOf(this.db, ratings),
    );
    if (archetype === null) {
      return {
        ratingCount: ratings.length,
        types,
        archetype,
        line: plain,
        linePhrasedByAi: false,
        flavour,
      };
    }
    const phrased = await this.#phraseLine(ctx, {
      ratingCount: ratings.length,
      types,
      archetype,
    });
    return {
      ratingCount: ratings.length,
      types,
      archetype,
      line: phrased ?? plain,
      linePhrasedByAi: phrased !== null,
      flavour,
    };
  }

  async agreement(ctx: Ctx, userId: string): Promise<TasteAgreementDto> {
    const viewer = this.#requireKey(ctx, "compare tastes");
    if (!isUuid(userId) || userId === viewer) {
      throw new NotFoundError(PROFILE_NOT_SHARED);
    }
    const [other] = await this.#users([userId]);
    if (other === undefined || !canSeeProfile(ctx, { userId })) {
      throw new NotFoundError(PROFILE_NOT_SHARED);
    }
    const scope = await visibilityScope(this.db, ctx);
    // F-55 (FR-7): the same gate as `compare` (L11). Agreement is between
    // friends, so a stranger or a pending request gets the refusal a missing
    // person gets, not counts drawn from their public reviews.
    if (
      scope.kind === "nothing" ||
      (scope.kind !== "everything" && !scope.friendIds.includes(other.id))
    ) {
      throw new NotFoundError(PROFILE_NOT_SHARED);
    }
    const ratings = await ratingsOfMany(this.db, scope, [viewer, other.id]);
    return agreementRow(
      ratings.get(viewer) ?? [],
      ratings.get(other.id) ?? [],
      other,
    );
  }

  async friendAgreements(ctx: Ctx): Promise<readonly TasteAgreementDto[]> {
    const viewer = this.#requireKey(ctx, "compare tastes");
    const friendIds = friendIdsOf(viewer, await friendshipsOf(this.db, viewer));
    if (friendIds.length === 0) return [];
    const scope = await visibilityScope(this.db, ctx);
    const friends = (await this.#users(friendIds)).filter(
      (row) => bypassesPolicy(ctx) || canSeeProfile(ctx, { userId: row.id }),
    );
    // One read for yours and every friend's ratings (CB-3), not a scan per
    // friend in sequence.
    const ratings = await ratingsOfMany(this.db, scope, [
      viewer,
      ...friends.map((friend) => friend.id),
    ]);
    const mine = ratings.get(viewer) ?? [];
    const rows = friends.map((friend) =>
      agreementRow(mine, ratings.get(friend.id) ?? [], friend),
    );
    return rows.sort(
      (a, b) => b.shared - a.shared || a.name.localeCompare(b.name),
    );
  }

  async compare(
    ctx: Ctx,
    input: TasteCompareInput,
  ): Promise<readonly TasteCompareRowDto[]> {
    const viewer = this.#requireKey(ctx, "compare tastes");
    const itemType = input?.itemType ?? null;
    if (itemType !== null && !isItemType(itemType)) {
      throw new ValidationError(`not an item type: ${String(itemType)}`);
    }
    const userId = input?.userId;
    if (typeof userId !== "string" || !isUuid(userId) || userId === viewer) {
      return [];
    }
    const [other] = await this.#users([userId]);
    if (other === undefined || !canSeeProfile(ctx, { userId })) return [];
    const scope = await visibilityScope(this.db, ctx);
    // L11: a compare is between friends. Anyone else gets nothing: not their
    // reviews, which every signed-in viewer could otherwise read, and not an
    // error that would say the id exists.
    if (scope.kind !== "everything") {
      if (scope.kind === "nothing" || !scope.friendIds.includes(other.id)) {
        return [];
      }
    }
    const ratings = await ratingsOfMany(this.db, scope, [viewer, other.id]);
    const mine = ratings.get(viewer) ?? [];
    const theirs = ratings.get(other.id) ?? [];
    // The same gate as `agreement`, over every type: the chips filter rows,
    // they do not reopen a comparison too thin to show.
    if (agreementOf(mine, theirs).shared < AGREEMENT_MIN_SHARED) return [];
    const wanted = new Set(
      theirs.map((rating) => ratingKey(rating.type, rating.itemId)),
    );
    const both = mine.filter(
      (rating) =>
        wanted.has(ratingKey(rating.type, rating.itemId)) &&
        (itemType === null || rating.type === itemType),
    );
    return compareRows(mine, theirs, await this.#names(both), itemType);
  }

  async #names(
    refs: readonly { readonly type: ItemType; readonly itemId: string }[],
  ): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    const byType = new Map<ItemType, string[]>();
    for (const ref of refs) {
      byType.set(ref.type, [...(byType.get(ref.type) ?? []), ref.itemId]);
    }
    if (byType.size === 0) return names;
    const { rows } = await this.db.execute<{
      readonly type: string;
      readonly id: string;
      readonly name: string;
    }>(
      sql`${sql.join(
        [...byType].map(
          ([type, ids]) => sql`
          select ${type}::text as type, x.id::text as id, x.name
          from public.${sql.identifier(NAME_TABLE[type])} x
          where x.id = any(${uuidArray(ids, "itemId")})`,
        ),
        sql` union all `,
      )}`,
    );
    for (const row of rows) {
      if (isItemType(row.type))
        names.set(ratingKey(row.type, row.id), row.name);
    }
    return names;
  }

  async #users(ids: readonly string[]): Promise<UserRow[]> {
    const { rows } = await this.db.execute<UserRow>(sql`
      select u.id::text as id, u.name, u.image
      from public."user" u
      where u.id = any(${uuidArray(ids, "userId")})
        and coalesce(u.disabled, false) = false`);
    return rows;
  }
}
