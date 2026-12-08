/**
 * `classifyCapturePhoto` (decisions D.3): the photo router's one field. It
 * addresses `CapturePhotoActor` by the session's own id, so nothing in `args`
 * can make it sort another person's photo; the actor's `FileActor.verify`
 * refusal lands on the result union; a deployment with photo routing off is
 * refused before any actor is asked; and the per-request model cap counts it.
 */
import {
  type AiCapabilities,
  type CapturePhotoClassificationDto,
  ForbiddenError,
  NO_AI_CAPABILITIES,
} from "@cellar-assistant/contracts";
import { execute, parse, validate } from "graphql";
import { describe, expect, it } from "vitest";
import { MAX_MODEL_BACKED_FIELDS, queryCostRule } from "../limits.ts";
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

const FILE = "22222222-2222-4222-8222-222222222222";

const ON: AiCapabilities = { ...NO_AI_CAPABILITIES, photoRouting: true };

const label: CapturePhotoClassificationDto = {
  kind: "LABEL",
  itemType: "WINE",
  kindConfidence: 0.97,
  itemTypeConfidence: 0.93,
};

const CLASSIFY = `mutation { classifyCapturePhoto(fileId: "${FILE}") {
  __typename
  ... on CapturePhotoClassification { kind itemType kindConfidence itemTypeConfidence }
  ... on ActorError { code reason }
} }`;

const aliased = (count: number) =>
  `mutation { ${Array.from(
    { length: count },
    (_, index) =>
      `c${index}: classifyCapturePhoto(fileId: "${FILE}") { __typename }`,
  ).join("\n")} }`;

describe("classifyCapturePhoto", () => {
  it("asks the viewer's own CapturePhotoActor about the file", async () => {
    const { invoke, calls } = stubSidecar({
      "UserActor.aiCapabilities": () => ON,
      "CapturePhotoActor.classify": () => label,
    });
    const result = await run(CLASSIFY, testContext(invoke, viewer));
    expect(result.errors).toBeUndefined();
    expect(result.data?.classifyCapturePhoto).toEqual({
      __typename: "CapturePhotoClassification",
      ...label,
    });
    const classify = calls.find((call) => call.method === "classify");
    expect(classify).toMatchObject({
      actorType: "CapturePhotoActor",
      actorId: viewer.id,
      args: [
        expect.objectContaining({ viewerId: viewer.id }),
        { fileId: FILE },
      ],
    });
  });

  it("serves the router's 'not sure' as nulls, for the client's ask", async () => {
    const { invoke } = stubSidecar({
      "UserActor.aiCapabilities": () => ON,
      "CapturePhotoActor.classify": () => ({
        kind: null,
        itemType: null,
        kindConfidence: 0.4,
        itemTypeConfidence: 0.3,
      }),
    });
    const result = await run(CLASSIFY, testContext(invoke, viewer));
    expect(result.data?.classifyCapturePhoto).toMatchObject({
      kind: null,
      itemType: null,
    });
  });

  it("puts the actor's refusal of another person's file on the union", async () => {
    const { invoke } = stubSidecar({
      "UserActor.aiCapabilities": () => ON,
      "CapturePhotoActor.classify": () => {
        throw new ForbiddenError("that file is not yours to sort");
      },
    });
    const result = await run(CLASSIFY, testContext(invoke, viewer));
    expect(result.data?.classifyCapturePhoto).toEqual({
      __typename: "ForbiddenError",
      code: "FORBIDDEN",
      reason: null,
    });
  });

  it("refuses a signed-out caller before addressing any actor", async () => {
    const { invoke, calls } = stubSidecar({});
    const result = await run(CLASSIFY, testContext(invoke, null));
    expect(result.data?.classifyCapturePhoto).toMatchObject({
      __typename: "ForbiddenError",
    });
    expect(calls).toHaveLength(0);
  });

  it("refuses with AI_UNCONFIGURED when photo routing is off, and reads no photo", async () => {
    const { invoke, calls } = stubSidecar({
      "UserActor.aiCapabilities": () => NO_AI_CAPABILITIES,
      "CapturePhotoActor.classify": () => label,
    });
    const result = await run(CLASSIFY, testContext(invoke, viewer));
    expect(result.data?.classifyCapturePhoto).toEqual({
      __typename: "ConflictError",
      code: "CONFLICT",
      reason: "AI_UNCONFIGURED",
    });
    expect(calls.map((call) => call.method)).not.toContain("classify");
  });

  it("is counted by the per-request model cap", () => {
    const over = validate(schema, parse(aliased(MAX_MODEL_BACKED_FIELDS + 1)), [
      queryCostRule(),
    ]);
    expect(over.map((error) => error.message).join("\n")).toMatch(
      /run a model inference/,
    );
    expect(
      validate(schema, parse(aliased(MAX_MODEL_BACKED_FIELDS)), [
        queryCostRule(),
      ]),
    ).toEqual([]);
  });
});
