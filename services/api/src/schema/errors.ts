/**
 * The five typed errors §8.3 names, as GraphQL object types.
 *
 * They are registered against the **classes** from `@cellar-assistant/contracts`,
 * so `plugin-errors` can match a thrown error to its type with `instanceof`.
 * That is why `dapr.ts` reconstructs the class from the wire envelope instead
 * of passing the plain object through.
 */
import {
  ACTOR_ERROR_CODES,
  ACTOR_ERROR_REASONS,
  type ActorError,
  BudgetExceededError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@cellar-assistant/contracts";
import type { GraphQLResolveInfo } from "graphql";
import type { ApiContext } from "../context.ts";
import { builder } from "./builder.ts";

/**
 * The actors' one "no such row" wording, `CellarActor(<key>) has no row`
 * (`absentRow` in `services/actors/src/lib/actor-base.ts`). It is right for
 * logs and tests and wrong for a person: it names a class and a raw key
 * (W1-15).
 */
const ABSENT_ROW = /^([A-Z][A-Za-z]*?)Actor\(.*\) has no row$/s;

/** `TierList` → "tier list": the actor's subject, in words. */
const subjectOf = (type: string): string =>
  type.replace(/(?<=[a-z])(?=[A-Z])/g, " ").toLowerCase();

/**
 * What a client is told. A `NotFoundError` in the actors' absent-row wording
 * becomes one plain sentence that names the kind of thing and nothing else.
 * Absent and hidden rows share the actors' bytes, so they share these too:
 * still no existence oracle (D24). Every other message passes through.
 */
export const publicMessage = (error: Error): string => {
  // By code, not `instanceof`: the union already chose the type, and a test
  // or a second copy of contracts may hand over another class's instance.
  if ((error as Partial<ActorError>).code !== "NOT_FOUND") return error.message;
  const match = ABSENT_ROW.exec(error.message);
  if (match === null) return error.message;
  const subject = subjectOf(match[1] ?? "");
  return `That ${subject === "" ? "thing" : subject} doesn't exist, or it isn't shared with you.`;
};

/** What anyone whose session has ended is told, whatever they tried to save. */
export const SIGNED_OUT_MESSAGE = "You’re signed out. Sign in again.";

/**
 * Whether this is a save with nobody signed in (RESILIENCE-9, -10). To an
 * anonymous caller an actor answers `NOT_FOUND` for a private row, the same as
 * for no row at all, and on a save that told an owner whose session had ended
 * that their cellar didn't exist. It depends on the caller alone, never on the
 * row or the refusal, so it says nothing about what exists (D24). Reads keep
 * the actors' own answer.
 */
const isSignedOutSave = (
  { viewer }: ApiContext,
  { operation }: GraphQLResolveInfo,
): boolean => viewer === null && operation.operation === "mutation";

const messageFor = (
  error: Error,
  _args: object,
  context: ApiContext,
  info: GraphQLResolveInfo,
): string =>
  isSignedOutSave(context, info) ? SIGNED_OUT_MESSAGE : publicMessage(error);

export const ErrorInterface = builder.interfaceRef<Error>("Error").implement({
  description: "Anything a client can be told about and act on.",
  fields: (t) => ({
    message: t.string({ resolve: messageFor }),
  }),
});

/**
 * The five codes, as an enum rather than a `String!`.
 *
 * Built from the same `ACTOR_ERROR_CODES` constant the actors throw with and
 * `parseActorErrorPayload` checks against, so the SDL cannot drift from the
 * wire: an envelope whose `code` is not one of these is never reconstructed as
 * a typed error in the first place (`packages/contracts/src/errors.ts`), which
 * is what makes serialising through an enum safe — there is no value that
 * could reach this field and fail to serialise.
 *
 * On the wire nothing changes: an enum serialises as its name, and the names
 * are the strings `code` always carried. What changes is the client's type —
 * gql.tada now gives `code` as the union of five literals, so a comparison
 * against a misspelt or retired code is a compile error instead of a branch
 * that silently never runs.
 */
export const ActorErrorCodeEnum = builder.enumType("ActorErrorCode", {
  description:
    "The coarse classification every ActorError carries. Fixed by plan §8.3; " +
    "a new value would be a breaking change, unlike `ActorErrorReason`.",
  values: ACTOR_ERROR_CODES,
});

/**
 * The finer discriminator, for the cases where one `code` covers several
 * outcomes a client must branch on. Nullable, and null on most errors.
 */
export const ActorErrorReasonEnum = builder.enumType("ActorErrorReason", {
  description:
    "A stable sub-classification of an ActorError, for the cases where `code` " +
    "alone is too coarse to act on. Additive: new values may appear, so treat " +
    "an unrecognised one as if `reason` were null and fall back to `code`.",
  // `SIGNED_OUT` is this layer's own: an actor never throws it.
  values: [...ACTOR_ERROR_REASONS, "SIGNED_OUT"] as const,
});

/** Carries the machine-readable code actors throw with. */
const ActorErrorInterface = builder
  .interfaceRef<ActorError>("ActorError")
  .implement({
    interfaces: [ErrorInterface],
    fields: (t) => ({
      code: t.expose("code", {
        type: ActorErrorCodeEnum,
        description:
          "What kind of refusal this is. Branch on `reason` first when it is " +
          "set, then on this; never on `message`.",
      }),
      /**
       * Never parse `message` to tell two errors apart — that is what this is
       * for. `sendFriendRequest`, for one, has three distinct CONFLICTs.
       */
      reason: t.field({
        type: ActorErrorReasonEnum,
        nullable: true,
        description:
          "Machine-readable discriminator within `code`, or null when `code` " +
          "says everything there is to say. Switch on this, never on `message`.",
        resolve: (error, _args, context, info) =>
          isSignedOutSave(context, info) ? "SIGNED_OUT" : error.reason,
      }),
      /**
       * N07: a budget refusal says when asking again can work, so a client
       * can say "try again after 3:40 PM" without parsing `message`.
       */
      retryAt: t.field({
        type: "DateTime",
        nullable: true,
        description:
          "When asking again can first succeed (a per-user window freeing a " +
          "slot, or the month turning), or null when no time clears it.",
        resolve: (error) => error.retryAt,
      }),
    }),
  });

const errorType = (
  errorClass: new (message: string) => ActorError,
  name: string,
  description: string,
) => {
  builder.objectType(errorClass, {
    name,
    description,
    /**
     * Both interfaces, not just `ActorError`. The GraphQL spec requires an
     * object to declare every transitively implemented interface, and neither
     * Pothos nor `printSchema` checks it — `assertValidSchema` does, which is
     * why `print.ts` runs it before writing the file.
     */
    interfaces: [ActorErrorInterface, ErrorInterface],
    // Restated here: Pothos copies an interface's fields onto an object only
    // from the interfaces that list them directly, so `Error.message`'s
    // resolver never reached these types and the raw message went out.
    fields: (t) => ({
      message: t.string({ resolve: messageFor }),
    }),
  });
};

errorType(
  NotFoundError,
  "NotFoundError",
  "The row does not exist, or the viewer may not learn that it does.",
);
errorType(
  ForbiddenError,
  "ForbiddenError",
  "A policy function in packages/policy said no.",
);
errorType(
  ConflictError,
  "ConflictError",
  "A unique constraint, an optimistic-concurrency check, or a state machine.",
);
errorType(
  ValidationError,
  "ValidationError",
  "Input the actor rejected before touching the database.",
);
errorType(
  BudgetExceededError,
  "BudgetExceededError",
  "BudgetActor.reserve denied a paid external call.",
);
