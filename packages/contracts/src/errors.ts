/**
 * The errors actor methods throw, and the only ones `services/api` has to know
 * about. §8.3: "mutations return `<Command>Result` unions via `plugin-errors`:
 * the payload or a typed error (`NotFound`, `Forbidden`, `Conflict`,
 * `Validation`, `BudgetExceeded`)". A7 maps these five classes onto that union;
 * actors throw them, resolvers never construct them.
 *
 * Thrown across the Dapr wire an error arrives as a plain object, so the `code`
 * field — not `instanceof` — is what survives and what A7's mapping reads.
 */
export const ACTOR_ERROR_CODES = [
  "NOT_FOUND",
  "FORBIDDEN",
  "CONFLICT",
  "VALIDATION",
  "BUDGET_EXCEEDED",
] as const;

export type ActorErrorCode = (typeof ACTOR_ERROR_CODES)[number];

/* -------------------------------------------------------------------------- */
/* The optional discriminator                                                 */
/* -------------------------------------------------------------------------- */

/**
 * A stable, machine-readable **sub**-classification, for the cases where one
 * `code` covers several outcomes a client must tell apart.
 *
 * The five codes above are the contract §8.3 fixes and are deliberately coarse.
 * That is fine until a client has to *branch*: `UserActor.sendFriendRequest`
 * has three distinct `CONFLICT`s and a `VALIDATION`, and the frontend was
 * substring-matching the English message to decide whether to show "Send
 * request" or "Accept their request" (D8). A prose match is not an API.
 *
 * `reason` is **additive and optional**: most errors carry `null`, the wire
 * envelope omits it when absent, and a client that ignores it behaves exactly
 * as before. Adding a value to this list is a compatible change; changing or
 * removing one is not — treat each string as permanent once shipped.
 *
 * Values are namespaced by the thing they describe, not by the actor, so the
 * same reason can be thrown from more than one place if the situation is the
 * same one.
 */
export const ACTOR_ERROR_REASONS = [
  /** `sendFriendRequest` to yourself. `VALIDATION`. */
  "CANNOT_FRIEND_SELF",
  /** A `friends` row already exists in one direction or the other. `CONFLICT`. */
  "ALREADY_FRIENDS",
  /** *I* have an open `friend_requests` row to them. `CONFLICT`. */
  "FRIEND_REQUEST_ALREADY_SENT",
  /**
   * *They* have an open `friend_requests` row to me — the case a client turns
   * into an "Accept their request" affordance rather than an error. `CONFLICT`.
   */
  "FRIEND_REQUEST_ALREADY_RECEIVED",

  /* -- recipes (A7d item 8) ---------------------------------------------- */

  /**
   * `RecipeActor.addReview` when the viewer already has a `recipe_reviews` row
   * for this recipe (`recipe_reviews_recipe_id_user_id_key`). `CONFLICT`.
   *
   * The affordance a client turns this into is "edit your review", not a
   * retry — which is precisely why the message said so in English and the
   * frontend had nothing to branch on.
   */
  "REVIEW_ALREADY_EXISTS",
  /**
   * `RecipeActor.updateReview` / `deleteReview` naming a review written by
   * somebody else. `FORBIDDEN`.
   *
   * Distinct from the `NOT_FOUND` raised when the review is not on this recipe
   * at all: that one says "no such review here", this one says "not yours".
   */
  "NOT_REVIEW_AUTHOR",
  /**
   * `RecipeGroupActor.vote` / `removeVote` naming a recipe that is not a
   * member of this group. `NOT_FOUND`.
   *
   * B6's group-scoping check, made branchable: a client that assembled the
   * wrong `(groupId, recipeId)` pair can say so instead of reporting the
   * recipe as missing.
   */
  "RECIPE_NOT_IN_GROUP",

  /* -- image search (G32) ------------------------------------------------- */

  /**
   * An image search, or an image embedding, asked of a process whose
   * embedding model cannot embed a photograph: `AI_PROVIDER` unset, or a
   * provider/model other than `gemini-embedding-2` on `vertex-ai` /
   * `google-ai` (Ollama's `nomic-embed-text`, the per-worktree lane's
   * default, is text only). `CONFLICT` — the request is well-formed and the
   * deployment cannot serve it. A client turns this into "photo search isn't
   * available here", not a retry.
   */
  "IMAGE_SEARCH_UNAVAILABLE",

  /* -- AI outcomes (N07) -------------------------------------------------- */

  /**
   * A per-user budget window (`BudgetActor`'s `USER_CAPS`: the rolling hour
   * or day, or the calendar period — a UTC month by default, see
   * `BUDGET_USER_CAPS`) refused a paid or metered call for *this account*.
   * Everyone else is unaffected: `retryAt` is when this account's next call
   * fits — for the period cap, the next period start. `BUDGET_EXCEEDED`.
   */
  "USER_CAP",
  /**
   * The service-wide allowance refused the call: a seam's monthly request
   * cap, its free tier with no paid budget behind it, its monthly money, or a
   * kind an operator disabled or never configured. Not this account's doing;
   * `retryAt` is the start of the next month when the month is what binds,
   * `null` when only an operator can clear it. `BUDGET_EXCEEDED`.
   */
  "SERVICE_BUDGET",
  /**
   * This deployment has no AI provider for the feature at all (`AI_PROVIDER`
   * unset, so the seam kept its `unconfigured*` default). Nothing about the
   * request is wrong and no retry helps; a client hides or explains the
   * feature rather than offering "try again". `CONFLICT`, so an outbox
   * delivery still retries (a redeploy can install a provider) — the reason is
   * what tells a person not to wait for it.
   */
  "AI_UNCONFIGURED",
  /**
   * L31: the model provider answered HTTP 402 — the account behind the key has
   * run out of paid credit. Nothing about the request is wrong; an operator
   * tops the account up. `CONFLICT`, so an outbox delivery retries on its
   * ordinary backoff and the work resumes after the top-up. A client treats
   * it like `AI_UNCONFIGURED`: explain, don't offer "try again".
   */
  "AI_BILLING",
  /**
   * The model ran (or the input was refused before it could) and there was
   * nothing to read: no label photograph was attached, or the model's own
   * verdict was that the image shows no label. The answer to this is a better
   * photograph or the form by hand, never a retry of the same input.
   * `VALIDATION` when the model abstained, `CONFLICT` when no image was sent.
   */
  "NOTHING_READ",
  /**
   * X05: a label read abstained (`NOTHING_READ`'s case) and the model's own
   * `surfaceKind` said the photograph is a menu or drinks list — the one
   * near-miss a person can do something better with than retake. A client
   * offers "Looks like a menu — scan it as a menu?" instead of "try a sharper
   * shot". Learned at zero extra model calls: the verdict and the surface come
   * out of the same completion (`itemDefaultsSchema`), never a classifier.
   * `VALIDATION`. A client that does not know it falls back on its code, as
   * for any unknown reason.
   */
  "LOOKS_LIKE_MENU",

  /* -- tier lists (D4, wave B) -------------------------------------------- */

  /**
   * `TierListActor.undo` / `redo` named an `expectedSeq` that is not the edit
   * on top of the matching stack: the list changed since the caller read its
   * history (another tab or device undid, redid or edited), so stepping now
   * would take back — or put back — an edit the person never saw. Nothing is
   * written. `CONFLICT`. A client re-reads the history and says the list
   * changed, rather than retrying blind.
   */
  "TIER_LIST_HISTORY_MOVED",

  /* -- a bottle's level (qa2 VC-3) ----------------------------------------- */

  /**
   * `setItemPercentage` named an `expected` level the bottle is no longer at:
   * somebody poured since. Nothing is written. `CONFLICT`. A client reads the
   * level again and takes the same amount off that.
   */
  "LEVEL_CHANGED",
  /**
   * The same write on a bottle finished since. `CONFLICT`; there is no level
   * to pour from or give back to.
   */
  "BOTTLE_FINISHED",

  /* -- map (mapperf L5) --------------------------------------------------- */

  /**
   * A `MapActor` read ran past its 5 s statement timeout and Postgres
   * cancelled it (57014), so nothing keeps running after the caller gives up.
   * `BUDGET_EXCEEDED`. The tile route answers 503 with `retry-after: 5`; a
   * client does not retry a tile, and an "In view" page may be asked again
   * once the map settles.
   */
  "STATEMENT_TIMEOUT",

  /* -- batches (qa2 PR 2) ------------------------------------------------- */

  /**
   * Another confirm or import of yours is running (B18), or this batch still
   * is and can't be undone yet. `CONFLICT`. A client waits for it.
   */
  "BATCH_RUNNING",
  /** Undo more than a day after the batch. `CONFLICT`. */
  "BATCH_EXPIRED",
  /**
   * "Make it 4" when fewer untouched bottles are left than must go. Nothing
   * is written. `CONFLICT`.
   */
  "BATCH_TOUCHED",
  /**
   * The ready drafts are not the ones the button counted. Nothing is written.
   * `CONFLICT`. A client reads the summary again and asks again.
   */
  "READY_CHANGED",
] as const;

export type ActorErrorReason = (typeof ACTOR_ERROR_REASONS)[number];

export const isActorErrorReason = (value: unknown): value is ActorErrorReason =>
  typeof value === "string" &&
  (ACTOR_ERROR_REASONS as readonly string[]).includes(value);

/**
 * An ISO-8601 instant, or `null` — what {@link ActorError.retryAt} accepts.
 * Anything that does not parse as a date is dropped rather than carried, the
 * same rule `parseActorErrorPayload` applies to an unknown `reason`.
 */
const isoOrNull = (value: unknown): string | null => {
  if (typeof value !== "string" || value === "") return null;
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : new Date(at).toISOString();
};

export class ActorError extends Error {
  readonly code: ActorErrorCode;

  /**
   * The finer discriminator, or `null` when the `code` says everything there
   * is to say. Clients switch on this **before** falling back to `code`; they
   * never parse `message`.
   */
  readonly reason: ActorErrorReason | null;

  /**
   * When asking again can first succeed, as an ISO-8601 instant, or `null`
   * when there is no such time — most errors, and every refusal only an
   * operator can clear. Set by the budget refusals (`USER_CAP`: when the
   * rolling window frees a slot; `SERVICE_BUDGET`: when the month turns), so a
   * client can say "try again after 3:40 PM" instead of "try again later".
   * Additive and optional on the wire, like `reason`.
   */
  readonly retryAt: string | null;

  constructor(
    code: ActorErrorCode,
    message: string,
    reason: ActorErrorReason | null = null,
    retryAt: string | null = null,
  ) {
    super(message);
    this.code = code;
    this.reason = reason;
    this.retryAt = isoOrNull(retryAt);
    this.name = new.target.name;
  }
}

/** The aggregate does not exist, or the viewer may not learn that it does. */
export class NotFoundError extends ActorError {
  constructor(
    message: string,
    reason?: ActorErrorReason | null,
    retryAt?: string | null,
  ) {
    super("NOT_FOUND", message, reason ?? null, retryAt ?? null);
  }
}

/**
 * A policy function in `@cellar-assistant/policy` said no.
 *
 * Prefer `NotFoundError` where merely knowing the row exists is itself a leak
 * (a PRIVATE cellar, another user's menu scan); use `Forbidden` when the viewer
 * can already see the thing but may not perform this operation on it.
 */
export class ForbiddenError extends ActorError {
  constructor(
    message: string,
    reason?: ActorErrorReason | null,
    retryAt?: string | null,
  ) {
    super("FORBIDDEN", message, reason ?? null, retryAt ?? null);
  }
}

/** A unique constraint, an optimistic-concurrency check, or a state machine. */
export class ConflictError extends ActorError {
  constructor(
    message: string,
    reason?: ActorErrorReason | null,
    retryAt?: string | null,
  ) {
    super("CONFLICT", message, reason ?? null, retryAt ?? null);
  }
}

/**
 * What a method or field declared ahead of its code throws (qa2 PR 2). A
 * `CONFLICT` with no `reason` of its own: reasons are permanent once shipped,
 * and this never reaches a released client. {@link isNotBuilt} knows it by its
 * message, which is all that crosses the wire.
 */
export class NotBuiltError extends ConflictError {
  constructor(what: string) {
    super(`${what}${NOT_BUILT}`);
  }
}

const NOT_BUILT = " is not built yet";

export const notBuilt = (what: string): never => {
  throw new NotBuiltError(what);
};

export const isNotBuilt = (error: unknown): boolean =>
  error instanceof ActorError &&
  error.code === "CONFLICT" &&
  error.message.endsWith(NOT_BUILT);

/** Input the actor rejected before touching the database. */
export class ValidationError extends ActorError {
  constructor(
    message: string,
    reason?: ActorErrorReason | null,
    retryAt?: string | null,
  ) {
    super("VALIDATION", message, reason ?? null, retryAt ?? null);
  }
}

/** `BudgetActor.reserve` denied a paid external call. */
export class BudgetExceededError extends ActorError {
  constructor(
    message: string,
    reason?: ActorErrorReason | null,
    retryAt?: string | null,
  ) {
    super("BUDGET_EXCEEDED", message, reason ?? null, retryAt ?? null);
  }
}

export const isActorError = (error: unknown): error is ActorError =>
  error instanceof ActorError;

/* -------------------------------------------------------------------------- */
/* The wire envelope                                                          */
/* -------------------------------------------------------------------------- */

/**
 * The shape an actor must put in a failed invocation's response body for
 * `services/api` to re-raise a *typed* error rather than a generic 500.
 *
 * Actor authors: throw `NotFoundError` &c. and let the actor host's error
 * handler serialize `{ code, message }`. Anything else reaches GraphQL as an
 * unexpected error and is masked.
 *
 * `reason` is the optional fourth field of A7b's envelope: present only when
 * the error carries one, so a reader that does not know about it sees exactly
 * the `{ code, message }` body it saw before.
 */
export type ActorErrorPayload = {
  readonly code: ActorErrorCode;
  readonly message: string;
  readonly reason?: ActorErrorReason;
  /** ISO-8601; present only when the error carries one ({@link ActorError.retryAt}). */
  readonly retryAt?: string;
};

/**
 * The header that carries an envelope across the sidecar (A7b).
 *
 * Dapr's actor protocol signals an *application-level* failure with a response
 * header, **not** a status code — `pkg/actors/targets/app/transport/http`
 * checks `!= 200` and folds the response into `ERR_ACTOR_INVOKE_METHOD`
 * *before* it looks at any header, so an error body only survives the hop when
 * the host answers `200` and sets this. The sidecar then forwards the host's
 * status, content type, body **and this header** verbatim
 * (`pkg/api/http/actors.go`, `onDirectActorMessage`), across the remote hop too
 * (`pkg/actors/router`, `callRemoteActor`).
 *
 * So a caller cannot use `response.ok` alone to decide an invocation failed: a
 * `200` carrying this header is a *failure*, and its body is an
 * `ActorErrorPayload`. Both callers — `services/api/src/dapr.ts` and
 * `services/actors/src/lib/sidecar.ts` — check it; `services/actors/src/lib/actor-error-envelope.ts`
 * is the only thing that sets it.
 *
 * Compared case-insensitively: Go canonicalises it to
 * `X-Daprerrorresponseheader` and `fetch` lowercases on the way back.
 */
export const DAPR_ERROR_RESPONSE_HEADER = "x-daprerrorresponseheader";

const isActorErrorCode = (value: unknown): value is ActorErrorCode =>
  typeof value === "string" &&
  (ACTOR_ERROR_CODES as readonly string[]).includes(value);

const CONSTRUCTORS: Record<
  ActorErrorCode,
  new (
    message: string,
    reason?: ActorErrorReason | null,
    retryAt?: string | null,
  ) => ActorError
> = {
  NOT_FOUND: NotFoundError,
  FORBIDDEN: ForbiddenError,
  CONFLICT: ConflictError,
  VALIDATION: ValidationError,
  BUDGET_EXCEEDED: BudgetExceededError,
};

export const actorErrorForCode = (
  code: ActorErrorCode,
  message: string,
  reason?: ActorErrorReason | null,
  retryAt?: string | null,
): ActorError => new CONSTRUCTORS[code](message, reason, retryAt);

/**
 * Reconstructs a typed error from a response body, or returns `null` when the
 * body is not an actor error envelope. Never throws on malformed input.
 */
export const parseActorErrorPayload = (body: string): ActorError | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const candidate = parsed as {
    code?: unknown;
    message?: unknown;
    reason?: unknown;
    retryAt?: unknown;
  };
  if (!isActorErrorCode(candidate.code)) return null;
  return actorErrorForCode(
    candidate.code,
    typeof candidate.message === "string" ? candidate.message : candidate.code,
    // An unknown `reason` is dropped rather than carried through: a client that
    // switches on it must never be handed a value outside the union, and the
    // `code` is still exactly as informative as it was before `reason` existed.
    isActorErrorReason(candidate.reason) ? candidate.reason : undefined,
    // Likewise a `retryAt` that is not an instant: `ActorError` drops it.
    typeof candidate.retryAt === "string" ? candidate.retryAt : undefined,
  );
};
