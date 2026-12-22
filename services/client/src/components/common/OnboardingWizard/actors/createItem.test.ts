import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Client } from "urql";
import { emptyFormValues } from "../adapter";
import { DraftClosedError } from "../draft-bottles";
import { createOnboardedItem } from "./createItem";

/** A urql client that records each operation's variables and answers the
 * confirm and the readback poll, so the confirm input can be inspected. */
const recordingClient = () => {
  const sent: { kind: string; variables: Record<string, unknown> }[] = [];
  const reply = (data: unknown) => ({
    toPromise: async () => ({ data }),
  });
  const client = {
    mutation: (_doc: unknown, variables: Record<string, unknown>) => {
      sent.push({ kind: "mutation", variables });
      return reply({
        confirmItemOnboarding: {
          __typename: "ConfirmedItemOnboarding",
          itemId: "11111111-1111-4111-8111-111111111111",
          cellarItemId: null,
        },
      });
    },
    query: (_doc: unknown, variables: Record<string, unknown>) => {
      sent.push({ kind: "query", variables });
      return reply({ item: { __typename: "QueryItemSuccess" } });
    },
  } as unknown as Client;
  return { client, sent };
};

describe("createOnboardedItem", () => {
  test("F-54: the confirm asks the server to file no bottle (cellarId: null)", async () => {
    const { client, sent } = recordingClient();
    const values = { ...emptyFormValues(), name: "Demo Red" };
    await createOnboardedItem({
      urqlClient: client,
      type: "WINE",
      onboardingId: "22222222-2222-4222-8222-222222222222",
      values,
      brandName: "",
      barcode: "",
    });
    const confirm = sent.find((op) => op.kind === "mutation");
    const input = confirm?.variables.input as Record<string, unknown>;
    // Absent would let confirm fall back to the saved draft's cellar and file
    // a bottle there while the machine files its own: two bottles.
    assert.equal("cellarId" in input, true);
    assert.equal(input.cellarId, null);
  });
});

describe("a draft finished elsewhere (VE-9, VH-3)", () => {
  /** Confirms answer in order; `null` is an answer lost on the way. */
  const run = async (
    confirms: (Record<string, unknown> | null)[],
    status = "CONFIRMED",
  ) => {
    const client = {
      mutation: () => ({
        toPromise: async () => {
          const next = confirms.shift();
          return { data: next ? { confirmItemOnboarding: next } : undefined };
        },
      }),
      query: () => ({
        toPromise: async () => ({
          data: {
            item: { __typename: "QueryItemSuccess" },
            itemOnboarding: {
              __typename: "ItemOnboarding",
              id: "draft-1",
              status,
              reopenCount: 0,
            },
          },
        }),
      }),
    } as unknown as Client;
    const finish = { ours: false };
    return () =>
      createOnboardedItem({
        urqlClient: client,
        type: "WINE",
        onboardingId: "draft-1",
        values: { ...emptyFormValues(), name: "Demo Red" },
        brandName: "",
        barcode: "",
        finish,
      });
  };
  const confirmed = (alreadyFinished: boolean) => ({
    __typename: "ConfirmedItemOnboarding",
    itemId: "item-1",
    alreadyFinished,
  });
  const refusal = (typename: string, code: string) => ({
    __typename: typename,
    code,
    reason: null,
    message: "no",
  });

  test("somebody else's finish is not this form's add", async () => {
    const add = await run([confirmed(true)]);
    await assert.rejects(add(), DraftClosedError);
  });

  test("its own lost answer, asked again, is", async () => {
    const add = await run([null, confirmed(true)]);
    await assert.rejects(add(), (e) => !(e instanceof DraftClosedError));
    assert.equal(await add(), "item-1");
  });

  test("a match's finish refuses the confirm, and is said as finished", async () => {
    const add = await run([refusal("ConflictError", "CONFLICT")], "MATCHED");
    await assert.rejects(add(), DraftClosedError);
  });

  test("someone else's draft or cellar is refused, never called finished", async () => {
    for (const [typename, code] of [
      ["NotFoundError", "NOT_FOUND"],
      ["ForbiddenError", "FORBIDDEN"],
    ] as const) {
      const add = await run([refusal(typename, code), confirmed(true)]);
      await assert.rejects(add(), (e) => !(e instanceof DraftClosedError));
      // The refusal was no finish of this form's own.
      await assert.rejects(add(), DraftClosedError);
    }
  });
});
