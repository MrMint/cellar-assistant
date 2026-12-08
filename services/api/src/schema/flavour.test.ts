/**
 * Decisions part F's read surface: `Item.flavourProfile`, and the lexicon
 * words (`label`, `low`, `high`) the client reads with each axis rather than
 * keeping its own copy. The profile is read from the item's own
 * `FlavourProfileActor` (keyed like `ItemActor`), only for a signed-in viewer
 * and only while the deployment serves flavour profiles.
 */
import {
  type AiCapabilities,
  FLAVOUR_AXES,
  FLAVOUR_LEXICON_VERSION,
  type ItemFlavourProfileDto,
  NO_AI_CAPABILITIES,
} from "@cellar-assistant/contracts";
import { execute, parse } from "graphql";
import { describe, expect, it } from "vitest";
import { MODEL_BACKED_FIELDS } from "../limits.ts";
import { stubSidecar, testContext } from "../testing.ts";
import { schema } from "./index.ts";

const run = (document: string, context: ReturnType<typeof testContext>) =>
  execute({ schema, document: parse(document), contextValue: context });

const viewer = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "test@test.com",
  emailVerified: true,
  role: "user" as const,
};

const ON: AiCapabilities = { ...NO_AI_CAPABILITIES, flavourProfiles: true };

const BEER = {
  id: "b1",
  name: "A Beer",
  description: null,
  createdAt: "2026-09-09T00:00:00.000Z",
  updatedAt: "2026-09-09T00:00:00.000Z",
  createdById: viewer.id,
  barcodeCode: null,
  country: null,
  type: "BEER" as const,
  style: "ALTBIER",
  vintage: null,
  internationalBitternessUnit: 30,
  alcoholContentPercentage: 5,
};

const beerAxes = FLAVOUR_AXES.BEER;

const profile: ItemFlavourProfileDto = {
  axes: beerAxes.map((axis, index) => ({
    axis: axis.id,
    level: index === 0 ? null : 3,
  })),
  lexiconVersion: FLAVOUR_LEXICON_VERSION,
};

const QUERY = `{ item(type: BEER, id: "b1") { ... on QueryItemSuccess { data {
  flavourProfile { lexiconVersion axes(first: 20) { edges { node { axis label low high level } } } }
} } } }`;

const flavourOf = (result: Awaited<ReturnType<typeof run>>) =>
  (result.data?.item as { data: { flavourProfile: unknown } } | undefined)?.data
    .flavourProfile;

describe("Item.flavourProfile", () => {
  it("reads the item's own FlavourProfileActor and carries the lexicon's words", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemActor.get": () => BEER,
      "UserActor.aiCapabilities": () => ON,
      "FlavourProfileActor.profile": () => profile,
    });
    const result = await run(QUERY, testContext(invoke, viewer));
    expect(result.errors).toBeUndefined();
    expect(flavourOf(result)).toEqual({
      lexiconVersion: FLAVOUR_LEXICON_VERSION,
      axes: {
        edges: beerAxes.map((axis, index) => ({
          node: {
            axis: axis.id,
            label: axis.label,
            low: axis.low,
            high: axis.high,
            level: index === 0 ? null : 3,
          },
        })),
      },
    });
    expect(
      calls.find((call) => call.actorType === "FlavourProfileActor"),
    ).toMatchObject({
      actorId: "beer:b1",
      method: "profile",
      // `ctx` only: the actor's key is the item, and no argument names one.
      args: [expect.objectContaining({ viewerId: viewer.id })],
    });
  });

  it("is null when the item has no profile yet", async () => {
    const { invoke } = stubSidecar({
      "ItemActor.get": () => BEER,
      "UserActor.aiCapabilities": () => ON,
      "FlavourProfileActor.profile": () => null,
    });
    const result = await run(QUERY, testContext(invoke, viewer));
    expect(result.errors).toBeUndefined();
    expect(flavourOf(result)).toBeNull();
  });

  it("is null, and reads nothing, when flavour profiles are off", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemActor.get": () => BEER,
      "UserActor.aiCapabilities": () => NO_AI_CAPABILITIES,
      "FlavourProfileActor.profile": () => profile,
    });
    const result = await run(QUERY, testContext(invoke, viewer));
    expect(result.errors).toBeUndefined();
    expect(flavourOf(result)).toBeNull();
    expect(calls.map((call) => call.actorType)).not.toContain(
      "FlavourProfileActor",
    );
  });

  it("is null for a signed-out caller, with no actor asked", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemActor.get": () => BEER,
      "UserActor.aiCapabilities": () => ON,
      "FlavourProfileActor.profile": () => profile,
    });
    const result = await run(QUERY, testContext(invoke, null));
    expect(flavourOf(result)).toBeNull();
    expect(calls.map((call) => call.actorType)).not.toContain(
      "FlavourProfileActor",
    );
    expect(calls.map((call) => call.actorType)).not.toContain("UserActor");
  });

  it("drops an axis the lexicon no longer has rather than inventing words", async () => {
    const { invoke } = stubSidecar({
      "ItemActor.get": () => BEER,
      "UserActor.aiCapabilities": () => ON,
      "FlavourProfileActor.profile": () => ({
        axes: [
          { axis: "retired", level: 2 },
          { axis: beerAxes[0]?.id ?? "", level: 1 },
        ],
        lexiconVersion: FLAVOUR_LEXICON_VERSION,
      }),
    });
    const result = await run(QUERY, testContext(invoke, viewer));
    expect(flavourOf(result)).toMatchObject({
      axes: { edges: [{ node: { axis: beerAxes[0]?.id, level: 1 } }] },
    });
  });

  it("is a read, not a model-backed field (L35: SQL in the actor)", () => {
    expect(
      [...MODEL_BACKED_FIELDS.keys()].filter((key) =>
        key.endsWith(".flavourProfile"),
      ),
    ).toEqual([]);
  });
});
