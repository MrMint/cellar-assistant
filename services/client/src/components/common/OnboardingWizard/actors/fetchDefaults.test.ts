/**
 * F-6 (FR-3): one label photo is one `photo_decision` charge. The photo
 * router's answer rides into `startItemOnboarding` as `routedItemType`, so
 * the read reuses it instead of asking the type question again.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Client } from "urql";
import { createActor, toPromise } from "xstate";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { fetchDefaults, readDefaults } from "./fetchDefaults";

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

describe("where and when it was shot (C11)", () => {
  const shot = {
    place: { id: "00000000-0000-4000-8000-000000000003", name: "Bar" },
    photoTakenAt: "2026-12-22T18:00:00.000Z",
  };
  const start = (client: Client) =>
    readDefaults({
      urqlClient: client,
      itemType: "WINE",
      itemOnboardingId: "00000000-0000-4000-8000-000000000001",
      frontLabelFileId: "00000000-0000-4000-8000-000000000002",
      shot,
    });

  test("both go with the read, and with its second one in another kind", async () => {
    const { client, sent } = stub("BEER");
    await start(client);
    for (const input of sent) {
      assert.equal(input.placeId, shot.place.id);
      assert.equal(input.photoTakenAt, shot.photoTakenAt);
    }
  });

  test("a place gone by now is left out, and the label is still read", async () => {
    const { client, sent } = stub();
    const mutation = client.mutation.bind(client);
    client.mutation = ((document: never, variables: { input: Input }) => {
      if (!("placeId" in variables.input)) {
        return mutation(document, variables as never);
      }
      sent.push(variables.input);
      return {
        toPromise: async () => ({
          data: {
            startItemOnboarding: {
              __typename: "NotFoundError",
              code: "NOT_FOUND",
              message: "place not found",
            },
          },
        }),
      };
    }) as never;
    const answer = await start(client);
    assert.equal(sent.length, 2);
    assert.equal("placeId" in (sent[1] ?? {}), false);
    assert.equal(answer.defaults.values.name, "Demo");
    assert.equal(answer.cellarRefused, undefined);
  });
});

describe("Don't add to a cellar, picked at the camera (VN-4)", () => {
  const input = {
    itemType: "WINE" as const,
    itemOnboardingId: "00000000-0000-4000-8000-000000000001",
    frontLabelFileId: "00000000-0000-4000-8000-000000000002",
  };

  test("goes with the read, and never beside a cellar", async () => {
    const { client, sent } = stub();
    await readDefaults({ ...input, urqlClient: client, noCellar: true });
    await readDefaults({
      ...input,
      urqlClient: client,
      cellarId: "c1",
      noCellar: true,
    });
    await readDefaults({ ...input, urqlClient: client });
    assert.deepEqual(
      sent.map(({ noCellar }) => noCellar),
      [true, undefined, undefined],
    );
  });

  test("and with the second read, when the label was another kind", async () => {
    const { client, sent } = stub("BEER");
    const { client: empty } = {
      client: {
        mutation: (...args: Parameters<Client["mutation"]>) => ({
          toPromise: async () => {
            const answer = await client.mutation(...args).toPromise();
            answer.data.startItemOnboarding.defaults = null;
            return answer;
          },
        }),
      } as unknown as Client,
    };
    await readDefaults({ ...input, urqlClient: empty, noCellar: true });
    assert.deepEqual(
      sent.map(({ noCellar }) => noCellar),
      [true, true],
    );
  });

  test("a draft whose photo is refused again still has it", async () => {
    const urqlClient = {
      mutation: () => ({
        toPromise: async () => ({
          data: {
            startItemOnboarding: {
              __typename: "ValidationError",
              message: "unreadable",
            },
          },
        }),
      }),
      query: () => ({
        toPromise: async () => ({
          data: {
            itemOnboarding: {
              __typename: "ItemOnboarding",
              id: input.itemOnboardingId,
              status: "FAILED",
              noCellar: true,
            },
          },
        }),
      }),
    } as unknown as Client;
    const actor = createActor(fetchDefaults, {
      input: {
        ...input,
        urqlClient,
        resumed: true,
        draft: { label: "wine", resumeHref: "/add" },
      },
    });
    actor.start();
    assert.equal((await toPromise(actor)).noCellar, true);
  });
});
