/**
 * `ActorError.code` is the `ActorErrorCode` enum, built from the contracts'
 * `ACTOR_ERROR_CODES`, and that is safe to serialise.
 *
 * It was a `String!` documented as "NOT_FOUND | FORBIDDEN | …" — a comment,
 * which gql.tada cannot read, so every client comparison against a code was
 * an untyped string compare. As an enum the client gets the five literals.
 *
 * Two things are pinned here because they are what make the change safe, and
 * one because it is what makes it *not* purely additive:
 *
 * 1. The enum's values are exactly the contracts' constant, so the SDL cannot
 *    grow or lose a code the actors do not throw.
 * 2. Every code serialises. An enum field throws on a value it does not know,
 *    so this would turn a typed error into a masked one if any path could
 *    hand it a stray string. None can — `parseActorErrorPayload` refuses an
 *    envelope whose code is not in the list — but that is a claim about
 *    another package, so it is exercised end to end here.
 * 3. **Not additive for one shape of document.** Two fields with one response
 *    name in one selection set must have the same type even on disjoint
 *    object types (OverlappingFieldsCanBeMerged), and `Barcode.code` and
 *    `LinkedBarcodeItem.code` are `String!`. A document selecting `code` on
 *    both a barcode branch and an error branch was valid and is now refused.
 *    The client aliases its barcode side (`barcodeCode: code`, in
 *    `services/client/src/lib/api/items.ts`); this test keeps the rule visible
 *    to the next person who wonders why.
 */
import {
  ACTOR_ERROR_CODES,
  type ActorErrorCode,
  actorErrorForCode,
} from "@cellar-assistant/contracts";
import {
  execute,
  getNamedType,
  isEnumType,
  isNonNullType,
  isObjectType,
  parse,
  validate,
} from "graphql";
import { describe, expect, it } from "vitest";
import { stubSidecar, testContext } from "../testing.ts";
import { schema } from "./index.ts";

const viewer = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "test@test.com",
  emailVerified: true,
  role: "user" as const,
};

describe("ActorErrorCode", () => {
  it("is exactly the contracts' ACTOR_ERROR_CODES", () => {
    const type = schema.getType("ActorErrorCode");
    if (!isEnumType(type)) throw new Error("ActorErrorCode is not an enum");
    expect(
      type
        .getValues()
        .map((value) => value.value)
        .sort(),
    ).toEqual([...ACTOR_ERROR_CODES].sort());
  });

  it("types `code` on the interface and on every implementation", () => {
    const actorError = schema.getType("ActorError");
    if (actorError === undefined) throw new Error("no ActorError");
    const holders = [
      actorError,
      ...schema.getPossibleTypes(
        actorError as Parameters<typeof schema.getPossibleTypes>[0],
      ),
    ];
    expect(holders.length).toBe(6);
    for (const holder of holders) {
      if (!("getFields" in holder)) throw new Error(`${holder.name}?`);
      const field = holder.getFields().code;
      expect(field, holder.name).toBeDefined();
      expect(isNonNullType(field?.type), holder.name).toBe(true);
      expect(getNamedType(field?.type)?.name, holder.name).toBe(
        "ActorErrorCode",
      );
    }
  });

  it.each(ACTOR_ERROR_CODES)(
    "serialises %s through a result union as its own name",
    async (code: ActorErrorCode) => {
      const { invoke } = stubSidecar({
        "PingActor.ping": () => {
          throw actorErrorForCode(code, `refused: ${code}`);
        },
      });
      const result = await execute({
        schema,
        document: parse(
          `mutation { ping { __typename ... on ActorError { code reason message } } }`,
        ),
        contextValue: testContext(invoke, viewer),
      });
      expect(result.errors).toBeUndefined();
      expect(result.data?.ping).toMatchObject({
        code,
        reason: null,
        message: `refused: ${code}`,
      });
    },
  );
});

describe("NotFoundError.message (W1-15)", () => {
  const refuse = async (message: string) => {
    const { invoke } = stubSidecar({
      "PingActor.ping": () => {
        throw actorErrorForCode("NOT_FOUND", message);
      },
    });
    const result = await execute({
      schema,
      document: parse(
        `mutation { ping { __typename ... on Error { message } } }`,
      ),
      contextValue: testContext(invoke, viewer),
    });
    expect(result.errors).toBeUndefined();
    const ping = result.data?.ping as { message: string } | undefined;
    return ping?.message;
  };

  it("never names an actor class or a raw key", async () => {
    const key = "44e0e65f-0000-4000-8000-000000000000";
    const message = await refuse(`CellarActor(${key}) has no row`);
    expect(message).toBe(
      "That cellar doesn't exist, or it isn't shared with you.",
    );
    expect(message).not.toMatch(/Actor|has no row|44e0e65f/);
    expect(await refuse("TierListActor(x) has no row")).toBe(
      "That tier list doesn't exist, or it isn't shared with you.",
    );
  });

  it("answers an absent and a hidden row with the same bytes (D24)", async () => {
    // Both arms raise `absentRow`; only the key differs.
    expect(await refuse("CellarActor(not-a-uuid) has no row")).toBe(
      await refuse(`CellarActor(${crypto.randomUUID()}) has no row`),
    );
  });

  it("passes any other message through", async () => {
    expect(await refuse("brew prefs for tea x not found")).toBe(
      "brew prefs for tea x not found",
    );
  });
});

describe("a save with nobody signed in (RESILIENCE-9, -10)", () => {
  const PRIVATE = "22222222-2222-4222-8222-222222222222";
  const MADE_UP = "33333333-3333-4333-8333-333333333333";
  const refuse = (key: string) => {
    throw actorErrorForCode("NOT_FOUND", `CellarActor(${key}) has no row`);
  };
  const answer = async (
    who: typeof viewer | null,
    document: string,
    handler: (key: string) => unknown = refuse,
  ) => {
    const { invoke } = stubSidecar({
      "CellarActor.update": handler,
      "CellarActor.get": handler,
    });
    const result = await execute({
      schema,
      document: parse(document),
      contextValue: testContext(invoke, who),
    });
    expect(result.errors).toBeUndefined();
    return result.data?.it;
  };
  const FIELDS = "__typename ... on ActorError { code reason message }";
  const save = (id: string) =>
    `mutation { it: updateCellar(cellarId: "${id}", input: { name: "x" }) { ${FIELDS} } }`;
  const read = (id: string) =>
    `query { it: cellar(id: "${id}") { ${FIELDS} } }`;

  it("says so, the same for a private cellar and a made-up one", async () => {
    const hidden = await answer(null, save(PRIVATE));
    expect(hidden).toMatchObject({
      reason: "SIGNED_OUT",
      message: "You’re signed out. Sign in again.",
    });
    expect(await answer(null, save(MADE_UP))).toEqual(hidden);
  });

  it.each(ACTOR_ERROR_CODES)("whatever the refusal: %s", async (code) => {
    expect(
      await answer(null, save(PRIVATE), () => {
        throw actorErrorForCode(code, "sign in to log a drink");
      }),
    ).toMatchObject({ code, reason: "SIGNED_OUT" });
  });

  it("leaves a signed-in person's refusal, and every read, as they were", async () => {
    const missing = {
      code: "NOT_FOUND",
      reason: null,
      message: "That cellar doesn't exist, or it isn't shared with you.",
    };
    expect(await answer(viewer, save(PRIVATE))).toMatchObject(missing);
    expect(await answer(null, read(PRIVATE))).toMatchObject(missing);
  });
});

describe("ActorError.retryAt (N07)", () => {
  it("serialises a budget refusal's reason and retry time, and null otherwise", async () => {
    const { invoke } = stubSidecar({
      "PingActor.ping": () => {
        throw actorErrorForCode(
          "BUDGET_EXCEEDED",
          "per-user cap reached",
          "USER_CAP",
          "2026-10-07T15:40:00.000Z",
        );
      },
    });
    const result = await execute({
      schema,
      document: parse(
        `mutation { ping { __typename ... on ActorError { code reason retryAt } } }`,
      ),
      contextValue: testContext(invoke, viewer),
    });
    expect(result.errors).toBeUndefined();
    expect(result.data?.ping).toEqual({
      __typename: "BudgetExceededError",
      code: "BUDGET_EXCEEDED",
      reason: "USER_CAP",
      retryAt: "2026-10-07T15:40:00.000Z",
    });

    const plain = stubSidecar({
      "PingActor.ping": () => {
        throw actorErrorForCode("CONFLICT", "nope", "AI_UNCONFIGURED");
      },
    });
    const conflict = await execute({
      schema,
      document: parse(
        `mutation { ping { ... on ActorError { reason retryAt } } }`,
      ),
      contextValue: testContext(plain.invoke, viewer),
    });
    expect(conflict.data?.ping).toEqual({
      reason: "AI_UNCONFIGURED",
      retryAt: null,
    });
  });
});

describe("the one document shape the enum makes invalid", () => {
  const barcodeTypes = ["Barcode", "LinkedBarcodeItem"] as const;

  it("is still the only shape: no other success type has a `code`", () => {
    // If a third type grows a `code: String!`, its documents hit the same
    // wall — this names them so the alias can be applied before a page breaks.
    const withCode = Object.values(schema.getTypeMap())
      .filter(isObjectType)
      .filter((type) => !type.name.startsWith("__"))
      .filter((type) => {
        const field = type.getFields().code;
        return (
          field !== undefined &&
          getNamedType(field.type)?.name !== "ActorErrorCode"
        );
      })
      .map((type) => type.name)
      .sort();
    // `BatchEntry.code` is safe: an entry is only ever a connection's node,
    // so no document selects it beside an error's `code`.
    expect(withCode.filter((name) => name !== "BatchEntry")).toEqual([
      ...barcodeTypes,
    ]);
  });

  it("refuses an unaliased barcode code beside an error code", () => {
    const refused = validate(
      schema,
      parse(`query { barcode(code: "x") {
        ... on Barcode { code }
        ... on ActorError { code }
      } }`),
    );
    expect(refused.map((error) => error.message).join("\n")).toMatch(
      /Fields "code" conflict/,
    );
  });

  it("accepts it once the barcode side is aliased, as the client does", () => {
    expect(
      validate(
        schema,
        parse(`query { barcode(code: "x") {
          ... on Barcode { barcodeCode: code }
          ... on ActorError { code reason message }
        } }`),
      ),
    ).toEqual([]);
  });
});
