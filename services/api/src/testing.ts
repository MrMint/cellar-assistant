/**
 * Test wiring: a schema executed against a stub sidecar.
 *
 * `execute` from `graphql` is used rather than an HTTP round trip so the tests
 * stay fast; `src/e2e.test.ts` covers the real yoga + sidecar path when the
 * compose stack is up.
 */
import type {
  ActorDescriptor,
  ActorInterface,
  ActorInvoker,
  CappedList,
  Page,
} from "@cellar-assistant/contracts";
import {
  anonymousCtx,
  ITEM_CARD_LIST_CAP,
  makeActorClient,
  pageArgs,
} from "@cellar-assistant/contracts";
import type { ViewerClaims } from "./auth/jwt.ts";
import type { ApiContext } from "./context.ts";

export type RecordedCall = {
  actorType: string;
  actorId: string;
  method: string;
  args: unknown[];
};

/**
 * A stub sidecar: records every invocation and answers from a lookup table
 * keyed `ActorType.method`. The handler is given the actor id first, because
 * for an entity actor the id *is* the argument (`ItemActor("wine:…").get()`).
 */
export const stubSidecar = (
  handlers: Record<string, (actorId: string, ...args: unknown[]) => unknown>,
) => {
  const calls: RecordedCall[] = [];
  const invoke = (async (
    descriptor: ActorDescriptor<ActorInterface>,
    actorId: string,
    method: string,
    ...args: unknown[]
  ) => {
    calls.push({ actorType: descriptor.actorType, actorId, method, args });
    const handler =
      handlers[`${descriptor.actorType}.${method}`] ??
      (descriptor.actorType === "ItemActor" && method === "card"
        ? composedItemCard(handlers)
        : undefined);
    if (handler === undefined) {
      throw new Error(`no stub for ${descriptor.actorType}.${method}`);
    }
    return handler(actorId, ...args);
  }) as unknown as ActorInvoker;
  return { invoke, calls };
};

type Handlers = Record<
  string,
  (actorId: string, ...args: unknown[]) => unknown
>;

const CARD_PAGE = pageArgs({ first: ITEM_CARD_LIST_CAP });

const cappedFrom = async (
  handler: Handlers[string] | undefined,
  actorId: string,
  ctx: unknown,
): Promise<CappedList<unknown>> => {
  if (handler === undefined) return { nodes: [], totalCount: 0 };
  const page = (await handler(actorId, ctx, CARD_PAGE)) as Page<unknown>;
  const nodes = page.entries.map((entry) => entry.node);
  return { nodes, totalCount: page.totalCount ?? nodes.length };
};

/**
 * A test that stubs `ItemActor.get` (and perhaps `score`, `myReview`,
 * `images`, `brands`) gets an `ItemActor.card` built from those handlers, so
 * a suite written before `card` existed keeps describing the same data. Only
 * the `card` call is recorded — that is the one the API now makes. A part with
 * no handler is its empty answer; a missing `get` fails the way it always did.
 */
const composedItemCard =
  (handlers: Handlers) =>
  async (actorId: string, ctx: unknown): Promise<unknown> => {
    const get = handlers["ItemActor.get"];
    if (get === undefined) throw new Error("no stub for ItemActor.card");
    const [item, score, myReview, images, brands] = await Promise.all([
      get(actorId, ctx),
      // A stub may answer with a value or a promise; Promise.resolve takes both.
      Promise.resolve(
        handlers["ItemActor.score"]?.(actorId, ctx) ?? {
          average: null,
          count: 0,
        },
      ),
      Promise.resolve(handlers["ItemActor.myReview"]?.(actorId, ctx) ?? null),
      cappedFrom(handlers["ItemActor.images"], actorId, ctx),
      cappedFrom(handlers["ItemActor.brands"], actorId, ctx),
    ]);
    return { item, score, myReview, images, brands };
  };

export const testContext = (
  invoke: ActorInvoker,
  viewer: ViewerClaims | null = null,
): ApiContext => {
  const ctx =
    viewer === null
      ? anonymousCtx("req-test")
      : {
          viewerId: viewer.id,
          kind:
            viewer.role === "admin" ? ("admin" as const) : ("user" as const),
          requestId: "req-test",
        };
  return { ctx, viewer, actor: makeActorClient(invoke, ctx) };
};
