/**
 * `MenuScanActor` and `MenuMatchJobActor` — B8 (migration plan §2.1, §1.4,
 * §8.5).
 *
 * > **`MenuScanActor(scanId)`**
 * > - Owns: `menu_scans`, `item_match_suggestions`.
 * > - Methods: `get`, `create(fileId, placeHint)`, `process` (system, outbox:
 * >   AI extraction, then `PlaceActor.addMenuFromScan`, then `match`), `match`
 * >   (system: vector match via `ItemSearchActor` / `RecipeSearchActor`, AI
 * >   verification in the 0.4–0.9 band), `actOnSuggestion`.
 * > - Visibility: scan owner only.
 * > - Replaces the `processing_status` event trigger, the HTTP shim
 * >   `onMenuScanComplete`, and the raw `fetch` from the server action.
 *
 * ## Two shapes §2.1 could not have anticipated
 *
 * 1. **`create(fileId, placeHint)` cannot be two scalars.** Every method here
 *    is reachable from a resolver and `process`/`match` are reachable from the
 *    outbox, whose payload is a JSON object (§1.4, and B4's finding that a
 *    bare scalar payload cannot be delivered at all). So every input below is
 *    an object, and the outbox-delivered ones are `Record<string, unknown>`-
 *    compatible by construction.
 * 2. **`match` may not call a search actor itself.** §8.5: "Entity actors
 *    never call collection, view, or search actors synchronously", and the
 *    outbox is one-way so it cannot carry an answer back. `match` therefore
 *    *starts* `MenuMatchJobActor`, which is a job actor and is on §8.5's
 *    "job → entity / registry / search" edge. See that actor's module doc.
 */
import type { ActorDescriptor } from "./actors.ts";
import type { Ctx } from "./ctx.ts";
import type {
  CompensationResult,
  DeadDeliveryNotice,
} from "./dead-delivery.ts";
import type { ItemRef } from "./items.ts";
import type { Page, PageArgs } from "./page.ts";
import type { PlaceMenuItemDto } from "./places.ts";

/* -------------------------------------------------------------------------- */
/* Enumerations                                                                */
/* -------------------------------------------------------------------------- */

/** `menu_scans.processing_status`, per its check constraint. */
export const MENU_SCAN_STATUSES = [
  "pending",
  "processing",
  "completed",
  "failed",
] as const;
export type MenuScanStatus = (typeof MENU_SCAN_STATUSES)[number];

export const isMenuScanStatus = (value: string): value is MenuScanStatus =>
  (MENU_SCAN_STATUSES as readonly string[]).includes(value);

/**
 * What the vision pass may call a line on a drinks menu.
 *
 * **This used to be deliberately wider than `MenuItemType`** — §2.1's pipeline
 * handles "wine, beer, spirit, coffee, sake, cocktail", while
 * `place_menu_items.detected_item_type`'s check constraint allowed only
 * `wine|beer|spirit|coffee|unknown`, so `MenuScanActor` wrote `unknown` for
 * the three types it could not spell and carried the real value in
 * `extracted_attributes.scanItemType` instead. B8b (migration plan) widened
 * the constraint to this exact list — `MenuItemType` is now defined in terms
 * of this type, not a narrower sibling of it — so `detected_item_type` holds
 * every value here directly. `20260928182317_place_menu_items_scan_columns`
 * backfilled the JSONB copy into the column and removed it, and the
 * AI-normalised search phrase moved out of the JSONB into
 * `place_menu_items.search_name` in the same change: both are columns, once.
 */
export const SCANNED_ITEM_TYPES = [
  "wine",
  "beer",
  "spirit",
  "coffee",
  "sake",
  "tea",
  "cocktail",
  "unknown",
] as const;
export type ScannedItemType = (typeof SCANNED_ITEM_TYPES)[number];

export const isScannedItemType = (value: string): value is ScannedItemType =>
  (SCANNED_ITEM_TYPES as readonly string[]).includes(value);

/* -------------------------------------------------------------------------- */
/* The confidence bands                                                        */
/* -------------------------------------------------------------------------- */

/**
 * §2.1: "AI verification in the 0.4–0.9 band."
 *
 * Confidence here is a *similarity*, not a distance: `1 - distance / 2` over
 * pgvector's cosine distance, which is the conversion `item_match_suggestions.confidence_score` (`numeric(3,2)`)
 * stores. Below `MIN` a candidate is dropped; at or above `AUTO` it is
 * suggested as-is; between the two it is put to the verifier.
 */
export const MATCH_MIN_CONFIDENCE = 0.4;
export const MATCH_AUTO_CONFIDENCE = 0.9;

/** Cosine distance (0–2) to the similarity the tables store. */
export const similarityFromDistance = (distance: number): number =>
  Math.max(0, Math.min(1, 1 - distance / 2));

/** The inverse, for handing a search actor a `maxDistance` cut-off. */
export const distanceFromSimilarity = (similarity: number): number =>
  Math.max(0, Math.min(2, 2 * (1 - similarity)));

export type MatchBand = "auto" | "verify" | "drop";

export const bandOf = (confidence: number): MatchBand => {
  if (confidence >= MATCH_AUTO_CONFIDENCE) return "auto";
  if (confidence >= MATCH_MIN_CONFIDENCE) return "verify";
  return "drop";
};

/* -------------------------------------------------------------------------- */
/* Match status (N06a)                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Where the *matching* half of a scan's pipeline is — the half
 * `processing_status` never described.
 *
 * `processing_status` turns `completed` when extraction finishes, which is
 * before the menu is filed against the place and before `MenuMatchJobActor`
 * has looked at a single line. A client that took `completed` as "done" (the
 * scanner did, and so did the place page's refetch) read the menu while it was
 * still empty, and the results page showed every line as "not yet matched"
 * while the job was still running. This is the signal that says when it
 * really is done. It is derived on every read, never stored — `jobs` and
 * `outbox` are the facts it is derived from.
 *
 * - `waiting`: extraction has not finished (`pending` / `processing`).
 * - `queued`: extraction finished and the match run is on its way through the
 *   outbox (`MenuScanActor.match` or `MenuMatchJobActor.start` still live).
 * - `running`: the `menu-match` job exists and has not finished.
 * - `completed`: the job finished; every line has its suggestions, or none.
 * - `failed`: the job failed, or the outbox gave up on starting it.
 * - `skipped`: there is nothing to match — the extraction failed, found no
 *   lines, or the scan has no place to file its lines against.
 */
export const MENU_SCAN_MATCH_STATUSES = [
  "waiting",
  "queued",
  "running",
  "completed",
  "failed",
  "skipped",
] as const;
export type MenuScanMatchStatus = (typeof MENU_SCAN_MATCH_STATUSES)[number];

/** The three answers nothing will change by itself: stop polling. */
export const isMatchStatusSettled = (status: MenuScanMatchStatus): boolean =>
  status === "completed" || status === "failed" || status === "skipped";

/**
 * Everything `deriveMatchStatus` reads. `jobStatus` and the two outbox flags
 * are only consulted once the scan is eligible for matching, so a caller may
 * leave them unread (`null` / `false`) for a scan that is not —
 * `MenuScanActor.get` does, and spends no query on a scan still extracting.
 */
export type MatchStatusFacts = {
  readonly processingStatus: MenuScanStatus;
  readonly effectivePlaceId: string | null;
  readonly itemsDetected: number;
  /** `jobs.status` of the scan's derived `menu-match` job, if the row exists. */
  readonly jobStatus: string | null;
  /** A live (`pending` / `delivering`) outbox row will start the match. */
  readonly matchQueued: boolean;
  /** An outbox row that would have started the match is `dead`. */
  readonly matchDeadLettered: boolean;
};

/** True when `process` will have enqueued a match run for this scan. */
export const isMatchEligible = (
  facts: Pick<
    MatchStatusFacts,
    "processingStatus" | "effectivePlaceId" | "itemsDetected"
  >,
): boolean =>
  facts.processingStatus === "completed" &&
  facts.effectivePlaceId !== null &&
  facts.itemsDetected > 0;

export const deriveMatchStatus = (
  facts: MatchStatusFacts,
): MenuScanMatchStatus => {
  if (
    facts.processingStatus === "pending" ||
    facts.processingStatus === "processing"
  ) {
    return "waiting";
  }
  if (!isMatchEligible(facts)) return "skipped";
  switch (facts.jobStatus) {
    case "pending":
    case "running":
      return "running";
    case "completed":
      return "completed";
    case "failed":
    case "cancelled":
      return "failed";
    case null:
      break;
  }
  if (facts.matchQueued) return "queued";
  if (facts.matchDeadLettered) return "failed";
  // Eligible, no job, nothing in flight and nothing dead: the match ran
  // somewhere this database cannot see (a scan matched by the pre-migration
  // pipeline left no `jobs` row). Nothing is coming, so it is settled —
  // answering `queued` would make a client poll forever.
  return "completed";
};

/* -------------------------------------------------------------------------- */
/* DTOs                                                                        */
/* -------------------------------------------------------------------------- */

export type MenuScanDto = {
  readonly id: string;
  readonly userId: string;
  /** The confirmed place, once one is known. */
  readonly placeId: string | null;
  readonly estimatedPlaceId: string | null;
  readonly manualPlaceOverride: string | null;
  /**
   * `manualPlaceOverride ?? placeId ?? estimatedPlaceId` — the place this scan
   * actually files its menu against. Derived, never stored.
   */
  readonly effectivePlaceId: string | null;
  readonly originalImageId: string;
  readonly processedImageId: string | null;
  readonly extractedText: string | null;
  readonly processingStatus: MenuScanStatus;
  /** N06a: the matching half of the pipeline; see `deriveMatchStatus`. */
  readonly matchStatus: MenuScanMatchStatus;
  readonly processingError: string | null;
  readonly confidenceScore: number | null;
  readonly processingModel: string | null;
  readonly processingDurationMs: number | null;
  readonly itemsDetected: number;
  readonly itemsMatched: number;
  readonly scannedAt: string | null;
  readonly processedAt: string | null;
  readonly createdAt: string | null;
  readonly updatedAt: string | null;
  /**
   * L10 (wave C seenat): the venue name the menu itself prints, read by the
   * extraction seam with its abstention first (L4); `null` when it declined.
   * A proposal only: the scan's place keeps its own name until its creator
   * confirms a rename (L24). Optional so older producers omit it.
   */
  readonly headerName?: string | null;
};

/**
 * How a scan's filed lines stand, counted by the server so a menu longer than
 * one page still gets an honest headline (N06a follow-up).
 *
 * Every line is in exactly one bucket: `matched` (confirmed), `toConfirm`, or
 * new (`lines - matched - toConfirm`). An AI suggestion nobody has accepted is
 * **not** a match — the headline used to count it as one, and read
 * "3 matched" beside "3 suggested matches to confirm".
 */
export type MenuScanMatchCounts = {
  /** `place_menu_items` rows filed for this scan. */
  readonly lines: number;
  /**
   * Confirmed: the line carries a verified item (`wine_id` … `tea_id`), a
   * linked recipe (`menu_item_recipes`), or an accepted suggestion — the last
   * because an acceptance reaches `place_menu_items` an outbox hop later.
   */
  readonly matched: number;
  /** Not confirmed, with at least one suggestion awaiting Accept / Reject. */
  readonly toConfirm: number;
};

/**
 * Exactly one of the seven `suggested_*_id` columns
 * (`check_single_suggested_item`), collapsed.
 */
export type MatchSuggestionTarget =
  | { readonly kind: "ITEM"; readonly item: ItemRef }
  | { readonly kind: "RECIPE"; readonly recipeId: string };

export type MatchSuggestionDto = {
  readonly id: string;
  /** Derived through `place_menu_items.menu_scan_id`; §2.2 asks for it. */
  readonly menuScanId: string | null;
  readonly placeMenuItemId: string;
  /**
   * UI parity G20: `place_menu_items.place_id` — the place whose menu the
   * line is on, so `/discoveries` can say where without a `menuScan` read per
   * suggestion. Every producer already joins `place_menu_items`.
   */
  readonly placeId: string;
  readonly menuItemName: string;
  readonly target: MatchSuggestionTarget;
  readonly confidenceScore: number;
  readonly matchReasoning: string | null;
  readonly similarityMetrics: Record<string, unknown> | null;
  readonly accepted: boolean | null;
  readonly rejected: boolean | null;
  readonly actedBy: string | null;
  readonly actedAt: string | null;
  readonly createdAt: string | null;
};

/* -------------------------------------------------------------------------- */
/* Inputs and results                                                          */
/* -------------------------------------------------------------------------- */

export type MenuScanPlaceHint = {
  /** A place the user picked. Written to `menu_scans.place_id`. */
  readonly placeId?: string | null;
  /** A guess from the map. Written to `menu_scans.estimated_place_id`. */
  readonly estimatedPlaceId?: string | null;
  /** Where the photo was taken; `menu_scans.scan_location` (`geography`). */
  readonly location?: { readonly lng: number; readonly lat: number } | null;
};

export type CreateMenuScanInput = {
  /** A `files.id` that `FileActor` has verified. */
  readonly originalImageId: string;
  readonly processedImageId?: string | null;
  readonly placeHint?: MenuScanPlaceHint | null;
};

/**
 * The error a stopped scan records (`menu_scans.processing_error`): its owner
 * stopped it (H5-86). A scan is `failed` with this error, not a new status.
 */
export const MENU_SCAN_STOPPED = "stopped";

/** Whether a scan's stored error says its owner stopped it. */
export const isStoppedScanError = (stored: string | null | undefined) =>
  stored === MENU_SCAN_STOPPED;

export type ProcessMenuScanResult = {
  readonly menuScanId: string;
  readonly status: MenuScanStatus;
  /** True when this delivery found the scan already extracted and did nothing. */
  readonly alreadyProcessed: boolean;
  readonly itemsDetected: number;
  /** The place the menu was filed against, if any. */
  readonly placeId: string | null;
  readonly reason: string;
};

export type MatchMenuScanResult = {
  readonly menuScanId: string;
  /** The `MenuMatchJobActor` id, deterministic in the scan id. */
  readonly jobId: string | null;
  readonly started: boolean;
  readonly reason: string;
};

/** One suggestion as `MenuMatchJobActor` hands it back. */
export type RecordedSuggestion = {
  readonly placeMenuItemId: string;
  readonly target: MatchSuggestionTarget;
  readonly confidenceScore: number;
  readonly matchReasoning?: string | null;
  readonly similarityMetrics?: Record<string, unknown> | null;
};

export type RecordSuggestionsInput = {
  /**
   * The menu items this batch covered — including the ones that matched
   * nothing, so a re-run can clear a stale pending suggestion rather than
   * leaving it behind.
   */
  readonly placeMenuItemIds: readonly string[];
  readonly suggestions: readonly RecordedSuggestion[];
};

export type RecordSuggestionsResult = {
  readonly menuScanId: string;
  readonly replaced: number;
  readonly created: number;
  /** `menu_scans.items_matched`, recomputed from rows rather than incremented. */
  readonly itemsMatched: number;
};

/**
 * `RESET` (F-11, FR-2) is the Undo of either: the suggestion is open again,
 * and an accepted match comes off its line (an item's through
 * `PlaceActor.verifyMenuItemMatch` with `match: null`, a recipe's through
 * `PlaceActor.unlinkMenuItemRecipe`).
 */
export const SUGGESTION_ACTIONS = ["ACCEPT", "REJECT", "RESET"] as const;
export type SuggestionAction = (typeof SUGGESTION_ACTIONS)[number];

export type ActOnSuggestionInput = {
  readonly suggestionId: string;
  readonly action: SuggestionAction;
};

export type ActOnSuggestionResult = {
  readonly suggestion: MatchSuggestionDto;
  /**
   * True when the acceptance was propagated beyond `item_match_suggestions`
   * through an outbox row targeting `PlaceActor` — `verifyMenuItemMatch` for an
   * item of any type (`place_menu_items` has a column per type), or
   * `linkMenuItemRecipe` for a recipe (B8c).
   *
   * False for a rejection and for a repeat of an action already taken. For a
   * `RESET`, true when clearing an accepted item match went out the same way. (Also
   * for a `SAKE` or `TEA` until `place_menu_items` gained their columns in
   * `20260928043553_place_menu_items_sake_tea_matches`.)
   */
  readonly propagated: boolean;
};

export type DeleteMenuScanResult = {
  readonly menuScanId: string;
  readonly deleted: boolean;
};

/* -------------------------------------------------------------------------- */
/* MenuScanActor                                                               */
/* -------------------------------------------------------------------------- */

export type MenuScanActorInterface = {
  get(ctx: Ctx): Promise<MenuScanDto>;
  /** Paged (§1.5): a scanned menu can be hundreds of lines. */
  suggestions(ctx: Ctx, page: PageArgs): Promise<Page<MatchSuggestionDto>>;
  /**
   * UI parity G19 — every line this scan extracted (`place_menu_items` with
   * `menu_scan_id = this scan`), matched or not: the scan page groups them by
   * menu category, so the order is category (uncategorised last), then name,
   * then id. Scan owner only, exactly as `get`.
   */
  menuItems(ctx: Ctx, page: PageArgs): Promise<Page<PlaceMenuItemDto>>;
  /** Counted fresh on every read; scan owner only, exactly as `get`. */
  matchCounts(ctx: Ctx): Promise<MenuScanMatchCounts>;
  create(ctx: Ctx, input: CreateMenuScanInput): Promise<MenuScanDto>;
  /**
   * Stop (H5-86, Places-Place `scan-slow`): the owner gives up on a scan
   * still reading. It ends `failed` with `MENU_SCAN_STOPPED` as its error,
   * and a read that finishes afterwards writes nothing. Scan owner only;
   * idempotent on a scan already failed; a read scan is a `ConflictError`.
   */
  stop(ctx: Ctx): Promise<MenuScanDto>;
  /**
   * Delete scan (F-47, FR-2): the owner removes a scan, in any state. Its
   * lines and their suggestions go with it (`place_menu_items.menu_scan_id`
   * cascades). Scan owner only; idempotent — a scan already gone is
   * `{ deleted: false }`, and so is one that is not the caller's, so the
   * answer is no oracle for somebody else's ids.
   */
  delete(ctx: Ctx): Promise<DeleteMenuScanResult>;
  actOnSuggestion(
    ctx: Ctx,
    input: ActOnSuggestionInput,
  ): Promise<ActOnSuggestionResult>;
};

/**
 * Delivered by the outbox — never by a resolver, which cannot name them.
 * `process` and `match` used to sit on the public interface although both
 * refuse anything but a privileged ctx and no resolver ever called either;
 * a public method is one `services/api` can type a call to, so they are here.
 */
export type InternalMenuScanActorInterface = {
  /** `system`; delivered by the outbox. Idempotent on `processing_status`. */
  process(
    ctx: Ctx,
    input?: Record<string, unknown>,
  ): Promise<ProcessMenuScanResult>;
  /** `system`; delivered by the outbox. Idempotent on the derived job id. */
  match(
    ctx: Ctx,
    input?: Record<string, unknown>,
  ): Promise<MatchMenuScanResult>;
  /**
   * `process`'s `onDead`: the outbox gave up on this scan's extraction, so
   * the scan has failed. Enqueued by the drainer alone, in the statement that
   * dead-letters the `process` row — including on the reclaim path, where
   * `process` never got the turn to write `failed` itself. `system` only;
   * idempotent (a `completed` or `failed` scan is left alone).
   */
  markFailed(ctx: Ctx, notice: DeadDeliveryNotice): Promise<CompensationResult>;
  /** `system`; called by `MenuMatchJobActor` (job → entity, §8.5). */
  recordSuggestions(
    ctx: Ctx,
    input: RecordSuggestionsInput,
  ): Promise<RecordSuggestionsResult>;
};

export const MenuScanActorDescriptor: ActorDescriptor<
  MenuScanActorInterface,
  InternalMenuScanActorInterface
> = {
  actorType: "MenuScanActor",
  category: "entity",
  methods: {
    get: {},
    suggestions: {},
    menuItems: {},
    matchCounts: {},
    // Enqueues menu extraction, then match verification.
    create: { modelBacked: true },
    stop: {},
    delete: {},
    actOnSuggestion: {},
  },
  internalMethods: {
    process: {},
    match: {},
    markFailed: {},
    // One batch of suggestions from `MenuMatchJobActor`, in one transaction.
    recordSuggestions: { timeoutMs: 20_000 },
  },
};

/* -------------------------------------------------------------------------- */
/* MenuMatchJobActor                                                           */
/* -------------------------------------------------------------------------- */

/** `jobs.kind` for the matching chain. */
export const MENU_MATCH_JOB_KIND = "menu-match";

/** How many menu lines one batch matches. */
export const MENU_MATCH_BATCH_SIZE = 25;

/** How many candidates a single line is allowed to produce. */
export const MENU_MATCH_MAX_CANDIDATES = 3;

export type MenuMatchJobPayload = {
  readonly menuScanId: string;
};

/**
 * The Dapr actor type. Nothing in `services/api` may address this job actor
 * (§8.5 starts a job from an entity actor's outbox row, never from a resolver);
 * its descriptor, `MenuMatchJobActorDescriptor` in `./jobs.ts`, exists so the
 * actor host's registry can tie the class to its contract.
 */
export const MENU_MATCH_JOB_ACTOR_TYPE = "MenuMatchJobActor";

/** `MenuScanActor.match` derives the job id from the scan id (§8.4). */
export const MENU_MATCH_JOB_NAMESPACE = "menu-match";

/* -------------------------------------------------------------------------- */
/* X07 — what a menu line means to the viewer                                  */
/* -------------------------------------------------------------------------- */

/**
 * A friend's rating at or above this is "loved it" on a menu line. Half
 * stars, so 4.5 and 5.
 */
export const MENU_LINE_FRIEND_LOVED_MIN_SCORE = 4.5;

/**
 * Only items the viewer rated at least this well can be named in "Like the
 * Lagavulin 16 you rated ★4.5": a chip that recommends by comparison to
 * something the viewer did not enjoy would be a strange reason to order.
 */
export const MENU_LINE_LIKE_MIN_SCORE = 4;

/**
 * The cosine distance (`<=>`, 0–2) between two `item_vectors` under which a
 * matched line's item counts as "like" one the viewer rated — and only
 * between items of the same kind (`menu-line-context.ts`: a wine's style and
 * grape, a spirit's type, a beer's style). Deliberately tight — a miss is a
 * missing chip, a false hit is a claim the viewer can see is wrong — and never
 * shown: the chip names the item and the viewer's own score, not a similarity
 * number (X07: no affinity percentages).
 *
 * Measured on N05's catalog with `nomic-embed-text`
 * (`eval/retrieval/like-you-rated.live.test.ts`): of 2,699 same-type pairs,
 * 0.2 admitted 15% (413) — Lagavulin beside The Macallan, any two Napa
 * Cabernets. 0.1 with the kind rule admits 58 (2.15%), every one a sibling
 * or a true neighbour: Ardbeg 10 ~ Laphroaig 10 at 0.090, Catena ~ Alamos
 * Malbec, Patrón ~ Don Julio Blanco. The kind rule is what removed La Crema
 * Chardonnay ~ La Crema Pinot Noir (0.079) and Cantillon Gueuze ~ Kriek; the
 * cost is a few near-misses such as Lagavulin 16 ~ Laphroaig 10 (0.106).
 */
export const MENU_LINE_LIKE_MAX_DISTANCE = 0.1;

/** How many friends' names a line carries for "Sam loved it". */
export const MENU_LINE_FRIEND_NAMES = 3;

/**
 * X07's grounded reasons for one matched menu line, each a fact read from the
 * viewer's own rows or their friends' public ratings — never a score the
 * system made up. Every field is optional on its own; a line with none of them
 * draws no chip.
 */
export type MenuLineForYouDto = {
  /**
   * A cellar the viewer created or co-owns that holds an unfinished bottle of
   * the matched item — the one stocked most recently ("In Bar Cart").
   */
  readonly cellarId: string | null;
  /** The viewer's own newest review score of the matched item ("You ★4.5"). */
  readonly yourScore: number | null;
  /**
   * Friends whose newest review of the matched item is at least
   * {@link MENU_LINE_FRIEND_LOVED_MIN_SCORE}, most recent first, at most
   * {@link MENU_LINE_FRIEND_NAMES} of them ("Sam loved it").
   */
  readonly lovedByFriendNames: readonly string[];
  /** How many friends that is in all ("Sam and 2 friends loved it"). */
  readonly lovedByFriendCount: number;
  /**
   * The item of the same type the viewer rated at least
   * {@link MENU_LINE_LIKE_MIN_SCORE} whose vector is nearest the matched
   * item's, within {@link MENU_LINE_LIKE_MAX_DISTANCE} — and only when the
   * viewer has not rated the matched item itself.
   */
  readonly likeYouRated: {
    readonly item: ItemRef;
    readonly score: number;
  } | null;
};

/** One menu line, as the viewer sees it (X07). */
export type MenuLineContextDto = {
  readonly lineId: string;
  /**
   * The viewer scanned the menu this line came from, so they may correct its
   * match (`PlaceActor.verifyMenuItemMatch`'s own rule, answered early so the
   * UI only offers "Not this" to someone it will not refuse).
   */
  readonly canCorrectMatch: boolean;
  /** `null` when the line has no matched item: nothing grounded to say. */
  readonly forYou: MenuLineForYouDto | null;
};
