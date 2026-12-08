/**
 * D.3: the photo router with a fake decider. A foreign or unverified file is
 * never read or classified; both floors; OTHER is an answer; unconfigured and
 * failed deciders throw (L5).
 */
import {
  type CapturePhotoClassificationDto,
  ConflictError,
  type Ctx,
  ForbiddenError,
} from "@cellar-assistant/contracts";
import { ActorId, DaprClient } from "@dapr/dapr";
import { describe, expect, it } from "vitest";
import type {
  DecisionAnswer,
  DecisionRequest,
  MeteredDecider,
} from "../lib/ai/decider-types.ts";
import type { DbOrTx } from "../lib/db.ts";
import { unconfiguredDecider } from "../lib/decisions.ts";
import type { VerifyFile } from "../lib/file-verification.ts";
import { CapturePhotoActor } from "./capture-photo-actor.ts";

const VIEWER = "11111111-1111-4111-8111-111111111111";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);

const userCtx = (viewerId: string | null): Ctx =>
  ({
    viewerId,
    kind: viewerId === null ? "anonymous" : "user",
    requestId: "r",
  }) as Ctx;

const choice = (value: string, p: number): DecisionAnswer => ({
  type: "choice",
  value,
  probabilities: { [value]: p },
  confidence: p,
});

const harness = (options: {
  answers?: Record<string, DecisionAnswer>;
  decider?: MeteredDecider;
  verify?: VerifyFile;
}) => {
  const requests: DecisionRequest[] = [];
  const loaded: string[] = [];
  const decider: MeteredDecider =
    options.decider ??
    (() => ({
      name: "gemini-decisions",
      decide: async (request) => {
        requests.push(request);
        return {
          answers: options.answers ?? {},
          inputTokens: 1,
          model: "fake",
        };
      },
    }));
  const actor = new CapturePhotoActor(
    new DaprClient({ daprHost: "127.0.0.1", daprPort: "3502" }),
    new ActorId(VIEWER),
    {} as DbOrTx,
    options.verify ??
      (async (_ctx, id) => ({ id, verifiedAt: "2026-12-07T00:00:00Z" })),
    decider,
    async (_ctx, ids) => {
      loaded.push(...ids);
      return ids.map(() => JPEG);
    },
  );
  return { actor, requests, loaded };
};

const classify = (
  h: ReturnType<typeof harness>,
  viewer: string | null = VIEWER,
): Promise<CapturePhotoClassificationDto> =>
  h.actor.classify(userCtx(viewer), { fileId: "f1" });

describe("CapturePhotoActor.classify", () => {
  it("asks kind and item type in one call, on the photo at low resolution", async () => {
    const h = harness({
      answers: { kind: choice("LABEL", 0.97), item_type: choice("BEER", 0.95) },
    });
    expect(await classify(h)).toEqual({
      kind: "LABEL",
      itemType: "BEER",
      kindConfidence: 0.97,
      itemTypeConfidence: 0.95,
    });
    expect(h.requests).toHaveLength(1);
    expect(Object.keys(h.requests[0]?.questions ?? {})).toEqual([
      "kind",
      "item_type",
    ]);
    expect(h.requests[0]?.input).toEqual([
      { kind: "image", bytes: JPEG, mimeType: "image/jpeg", resolution: "low" },
    ]);
  });

  it("below 0.9 on kind, the kind is null and the client asks", async () => {
    const h = harness({
      answers: { kind: choice("MENU", 0.89), item_type: choice("NONE", 0.99) },
    });
    expect(await classify(h)).toEqual({
      kind: null,
      itemType: null,
      kindConfidence: 0.89,
      itemTypeConfidence: 0.99,
    });
  });

  it("below 0.9 on item type, the item type is null; the kind stands", async () => {
    const h = harness({
      answers: { kind: choice("LABEL", 0.95), item_type: choice("WINE", 0.6) },
    });
    expect(await classify(h)).toMatchObject({
      kind: "LABEL",
      itemType: null,
      itemTypeConfidence: 0.6,
    });
  });

  it("OTHER at or above the floor is returned as OTHER, with its confidence (L46, L47)", async () => {
    const h = harness({
      answers: { kind: choice("OTHER", 0.93), item_type: choice("NONE", 0.9) },
    });
    expect(await classify(h)).toEqual({
      kind: "OTHER",
      itemType: null,
      kindConfidence: 0.93,
      itemTypeConfidence: 0.9,
    });
  });

  it("refuses an unverified file before reading or classifying it", async () => {
    const h = harness({
      verify: async (_ctx, id) => ({ id, verifiedAt: null }),
      answers: { kind: choice("LABEL", 0.99), item_type: choice("WINE", 0.99) },
    });
    await expect(classify(h)).rejects.toBeInstanceOf(ConflictError);
    expect(h.loaded).toEqual([]);
    expect(h.requests).toEqual([]);
  });

  it("refuses a foreign file (FileActor.verify refuses) before reading or classifying it", async () => {
    const h = harness({
      verify: async () => {
        throw new ForbiddenError("not your file");
      },
      answers: { kind: choice("LABEL", 0.99), item_type: choice("WINE", 0.99) },
    });
    await expect(classify(h)).rejects.toBeInstanceOf(ForbiddenError);
    expect(h.loaded).toEqual([]);
    expect(h.requests).toEqual([]);
  });

  it("refuses a caller who is not the key's viewer, or nobody", async () => {
    const h = harness({});
    await expect(
      classify(h, "22222222-2222-4222-8222-222222222222"),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(classify(h, null)).rejects.toBeInstanceOf(ForbiddenError);
    expect(h.loaded).toEqual([]);
  });

  it("unconfigured: throws AI_UNCONFIGURED, never an empty answer (L5)", async () => {
    const h = harness({ decider: unconfiguredDecider("photo_decision") });
    await expect(classify(h)).rejects.toMatchObject({
      reason: "AI_UNCONFIGURED",
    });
  });

  it("a failed decider call throws as it is (L5, L46)", async () => {
    const h = harness({
      decider: () => ({
        name: "gemini-decisions",
        decide: async () => {
          throw new Error("decider down");
        },
      }),
    });
    await expect(classify(h)).rejects.toThrow("decider down");
  });

  it("a blank file id is refused", async () => {
    const h = harness({});
    await expect(
      h.actor.classify(userCtx(VIEWER), { fileId: " " }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });
});
