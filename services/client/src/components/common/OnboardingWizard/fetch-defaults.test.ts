/**
 * `fetchDefaults` on a deployment with no AI provider (N07, D25).
 *
 * The session row `confirm` reads is written by `startItemOnboarding`, so the
 * call has to be made even where label reading is known to be unavailable —
 * a client that skipped it left every bottle on such a deployment
 * unsaveable. What changes there is only what the person is told: nothing.
 *
 *   bun run --filter @cellar-assistant/client test
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Client } from "urql";
import { createActor, toPromise } from "xstate";
import { fetchDefaults, readDefaults } from "./actors/fetchDefaults";
import type { DefaultValuesResult } from "./actors/types";

const nameOf = (document: unknown): string =>
  (document as { definitions: { name?: { value: string } }[] }).definitions[0]
    ?.name?.value ?? "?";

/** A client whose one mutation answers `startItemOnboarding` with `answer`. */
const stub = (answer: Record<string, unknown>) => {
  const mutations: string[] = [];
  const client = {
    mutation: (document: unknown) => {
      mutations.push(nameOf(document));
      return {
        toPromise: async () => ({ data: { startItemOnboarding: answer } }),
      };
    },
    query: () => ({
      toPromise: async () => ({
        data: {
          me: {
            __typename: "Viewer",
            id: "u1",
            aiCapabilities: {
              __typename: "AiCapabilities",
              semanticSearch: false,
              imageSearch: false,
              labelRead: false,
              menuScan: false,
              recipePhoto: false,
              tierListInsights: false,
              detailSuggestions: false,
              photoRouting: false,
              flavourProfiles: false,
              duplicateCheck: false,
            },
          },
        },
      }),
    }),
  } as unknown as Client;
  return { client, mutations };
};

const run = (client: Client): Promise<DefaultValuesResult> =>
  toPromise(
    createActor(fetchDefaults, {
      input: {
        urqlClient: client,
        itemType: "WINE",
        itemOnboardingId: "00000000-0000-4000-8000-000000000001",
        frontLabelFileId: "00000000-0000-4000-8000-000000000002",
      },
    }).start(),
  );

const refusal = (reason: string, code: string) => ({
  __typename: code === "VALIDATION" ? "ValidationError" : "ConflictError",
  code,
  reason,
  retryAt: null,
  message:
    "no AI provider is configured … Set AI_PROVIDER=ollama for a local model",
});

describe("fetchDefaults with no AI provider", () => {
  test("still starts the session confirm needs, and says nothing", async () => {
    const { client, mutations } = stub(refusal("AI_UNCONFIGURED", "CONFLICT"));
    const result = await run(client);
    assert.deepEqual(mutations, ["OnboardingStart"]);
    assert.equal(result.extractionError, undefined);
    assert.equal(result.confidence, 0);
  });

  test("a label that could not be read is still explained, in mapped words", async () => {
    const { client } = stub(refusal("NOTHING_READ", "VALIDATION"));
    const result = await run(client);
    assert.equal(result.extractionError?.kind, "nothing-read");
    assert.doesNotMatch(
      `${result.extractionError?.title} ${result.extractionError?.message}`,
      /AI_PROVIDER|ollama/,
    );
  });
});

describe("fetchDefaults when label reading is paused (F-7, FR-4)", () => {
  test("AI_BILLING is one quiet paused line, no retry, no billing words", async () => {
    const { client } = stub(refusal("AI_BILLING", "CONFLICT"));
    const result = await run(client);
    assert.equal(result.extractionError?.kind, "unavailable");
    assert.equal(result.extractionError?.canRetry, false);
    assert.equal(result.extractionError?.title, "Reading labels is paused");
    assert.doesNotMatch(
      `${result.extractionError?.title} ${result.extractionError?.message}`,
      /bill|credit|money|pay|didn't go through|try again/i,
    );
  });
});

describe("fetchDefaults resuming a saved draft (F-59)", () => {
  const draftId = "00000000-0000-4000-8000-000000000003";
  const cellarB = "00000000-0000-4000-8000-0000000000bb";
  const resumedClient = () => {
    const mutations: string[] = [];
    const client = {
      mutation: (document: unknown) => {
        mutations.push(nameOf(document));
        return {
          toPromise: async () => ({
            data: {
              startItemOnboarding: {
                __typename: "ItemOnboarding",
                id: draftId,
                itemType: "WINE",
                status: "NEEDS_DETAILS",
                defaults: { name: "GUESSED NAME", wine: { style: "WHITE" } },
                confidence: 0.4,
                barcode: null,
                barcodeType: null,
                frontLabelImageId: null,
                backLabelImageId: null,
                aiModel: null,
                userId: "u1",
                createdAt: "2026-11-27T00:00:00Z",
                updatedAt: "2026-11-27T00:00:00Z",
                cellarId: cellarB,
                draftFields: {
                  name: "Hillside Garnacha",
                  brandName: "Demo Valley Cellars",
                  attributes: { style: "RED", vintage: "2019-01-01" },
                },
              },
            },
          }),
        };
      },
    } as unknown as Client;
    return { client, mutations };
  };

  test("what the person typed and the draft's cellar come back", async () => {
    const { client } = resumedClient();
    const result = await toPromise(
      createActor(fetchDefaults, {
        input: {
          urqlClient: client,
          itemType: "WINE",
          itemOnboardingId: draftId,
          resumed: true,
        },
      }).start(),
    );
    assert.equal(result.defaults.values.name, "Hillside Garnacha");
    assert.equal(result.defaults.brandName, "Demo Valley Cellars");
    assert.equal(result.defaults.values.attributes.style, "RED");
    assert.equal(result.defaults.values.attributes.vintage, "2019");
    assert.equal(result.draftCellarId, cellarB);
    // Typed by the person: nothing of it is a guess to check.
    assert.equal(result.defaults.confidences.name, undefined);
  });

  test("a fresh read takes neither the typed fields nor the cellar", async () => {
    const { client, mutations } = resumedClient();
    const result = await toPromise(
      createActor(fetchDefaults, {
        input: {
          urqlClient: client,
          itemType: "WINE",
          itemOnboardingId: draftId,
        },
      }).start(),
    );
    assert.deepEqual(
      mutations,
      ["OnboardingStart"],
      "one call, no second read",
    );
    assert.equal(result.draftCellarId, undefined);
    assert.equal(result.defaults.values.attributes.style, "WHITE");
  });
});

describe("fetchDefaults when the label is another kind (decisions I)", () => {
  const session = (defaults: unknown) => ({
    __typename: "ItemOnboarding",
    id: "00000000-0000-4000-8000-000000000001",
    itemType: "WINE",
    status: "NEEDS_DETAILS",
    defaults,
    confidence: 0.9,
    barcode: null,
    barcodeType: null,
    frontLabelImageId: "00000000-0000-4000-8000-000000000002",
    backLabelImageId: null,
    aiModel: null,
    userId: "u1",
    createdAt: "2026-12-02T00:00:00Z",
    updatedAt: "2026-12-02T00:00:00Z",
    cellarId: null,
    draftFields: null,
    detectedItemType: "BEER",
  });

  test("a filled read in the detected kind is taken without a second read", async () => {
    const { client, mutations } = stub(
      session({ name: "Hop Valley IPA", beer: { style: "IPA" } }),
    );
    const result = await run(client);
    assert.deepEqual(mutations, ["OnboardingStart"], "one call, no re-run");
    assert.equal(result.itemType, "BEER");
    assert.equal(result.defaults.values.name, "Hop Valley IPA");
    assert.equal(
      result.itemOnboardingId,
      "00000000-0000-4000-8000-000000000001",
    );
  });

  test("an empty read is read again as the detected kind, once", async () => {
    const { client, mutations } = stub(session({}));
    const result = await run(client);
    assert.deepEqual(mutations, ["OnboardingStart", "OnboardingStart"]);
    assert.equal(result.itemType, "BEER");
  });

  test("a filled read in the detected kind keeps its look-alikes (F-12)", async () => {
    const { client } = stub({
      ...session({ name: "Hop Valley IPA", beer: { style: "IPA" } }),
      duplicateChecked: true,
      candidates: {
        edges: [
          { node: { confidence: 0.95, item: { name: "Hop Valley IPA" } } },
          { node: { confidence: 0.7, item: { name: "Hop Valley Pale" } } },
        ],
      },
    });
    const result = await run(client);
    assert.equal(result.itemType, "BEER");
    assert.equal(result.candidateCount, 2);
    assert.equal(result.duplicateChecked, true, "FR-2: the server's flag");
    assert.deepEqual(result.topCandidate, {
      name: "Hop Valley IPA",
      confidence: 0.95,
    });
  });
});

describe("fetchDefaults reads the duplicate check's flag (F-9, FR-2)", () => {
  test("absent (an older API, or no check): false", async () => {
    const { client } = stub({
      __typename: "ItemOnboarding",
      id: "00000000-0000-4000-8000-000000000001",
      itemType: "WINE",
      status: "NEEDS_DETAILS",
      defaults: { name: "Château Palmer" },
      confidence: 0.95,
      barcode: null,
      barcodeType: null,
      frontLabelImageId: "00000000-0000-4000-8000-000000000002",
      backLabelImageId: null,
      aiModel: null,
      userId: "u1",
      createdAt: "2026-12-02T00:00:00Z",
      updatedAt: "2026-12-02T00:00:00Z",
      cellarId: null,
      draftFields: null,
      detectedItemType: "WINE",
      candidates: {
        edges: [{ node: { confidence: 0.95, item: { name: "Palmer" } } }],
      },
    });
    const result = await run(client);
    assert.equal(result.duplicateChecked, false);
    assert.equal(result.candidateCount, 1);
  });
});

describe("fetchDefaults: the cellar goes with the read (H-43)", () => {
  test("sent when there is one, and left out when there is none", async () => {
    const inputs: Record<string, unknown>[] = [];
    const client = {
      mutation: (
        _document: unknown,
        variables: { input: Record<string, unknown> },
      ) => {
        inputs.push(variables.input);
        return {
          toPromise: async () => ({
            data: {
              startItemOnboarding: refusal("NOTHING_READ", "VALIDATION"),
            },
          }),
        };
      },
    } as unknown as Client;
    const input = {
      urqlClient: client,
      itemType: "WINE" as const,
      itemOnboardingId: "00000000-0000-4000-8000-000000000001",
    };
    await readDefaults({ ...input, cellarId: "cellar-1" });
    await readDefaults(input);
    assert.equal(inputs[0]?.cellarId, "cellar-1");
    assert.equal("cellarId" in (inputs[1] ?? {}), false);
  });
});
