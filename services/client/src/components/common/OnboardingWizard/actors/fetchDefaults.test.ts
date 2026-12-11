/**
 * F-6 (FR-3): one label photo is one `photo_decision` charge. The photo
 * router's answer rides into `startItemOnboarding` as `routedItemType`, so
 * the read reuses it instead of asking the type question again.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Client } from "urql";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { readDefaults } from "./fetchDefaults";

type Input = Record<string, unknown>;

/** A client answering every `startItemOnboarding` with a read of `kind`. */
const stub = (detected: ApiItemType | null = null) => {
  const sent: Input[] = [];
  const client = {
    mutation: (_document: unknown, variables: { input: Input }) => {
      sent.push(variables.input);
      return {
        toPromise: async () => ({
          data: {
            startItemOnboarding: {
              __typename: "ItemOnboarding",
              id: `onb-${sent.length}`,
              status: "COMPLETED",
              itemType: "WINE",
              defaults: { name: "Demo" },
              confidence: 0.9,
              detectedItemType: detected,
              reopenCount: 0,
              cellarId: null,
              draftFields: null,
              duplicateChecked: false,
              candidates: { edges: [] },
            },
          },
        }),
      };
    },
  } as unknown as Client;
  return { client, sent };
};

const read = (
  client: Client,
  routed?: { routedItemType: ApiItemType | null },
) =>
  readDefaults({
    urqlClient: client,
    itemType: "WINE",
    itemOnboardingId: "00000000-0000-4000-8000-000000000001",
    frontLabelFileId: "00000000-0000-4000-8000-000000000002",
    ...routed,
  });

describe("readDefaults sends the router's answer (F-6)", () => {
  test("a routed kind, and the router's unsure null, go to startItemOnboarding", async () => {
    const { client, sent } = stub();
    await read(client, { routedItemType: "BEER" });
    await read(client, { routedItemType: null });
    assert.equal(sent[0]?.routedItemType, "BEER");
    assert.equal(sent[1]?.routedItemType, null);
    assert.equal("routedItemType" in (sent[1] ?? {}), true);
  });

  test("a shot no router saw sends no answer, so the read asks", async () => {
    const { client, sent } = stub();
    await read(client);
    assert.equal("routedItemType" in (sent[0] ?? {}), false);
  });
});
