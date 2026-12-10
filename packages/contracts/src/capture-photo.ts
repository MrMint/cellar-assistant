/**
 * The photo router: what a captured photo shows (decisions build, part D.3).
 *
 * A `null` kind or item type means the decider was not sure enough (below its
 * 0.9 floor), and the client asks the person. `OTHER` at any confidence is an
 * answer the client meets with the same ask (L46, L47): it is never a dead
 * end. The confidences are for logic only and are never shown as numbers
 * (`FIELD_CONFIDENCES`).
 */
import type { ActorDescriptor } from "./actors.ts";
import type { Ctx } from "./ctx.ts";
import type { ItemType } from "./items.ts";

export const CAPTURE_PHOTO_KINDS = [
  "LABEL",
  "MENU",
  "RECIPE",
  "OTHER",
] as const;
export type CapturePhotoKind = (typeof CAPTURE_PHOTO_KINDS)[number];

export type CapturePhotoClassificationDto = {
  readonly kind: CapturePhotoKind | null;
  readonly itemType: ItemType | null;
  readonly kindConfidence: number;
  readonly itemTypeConfidence: number;
};

export type ClassifyCapturePhotoInput = {
  /** `files.id` of the photo; `FileActor.verify` must accept it for the caller. */
  readonly fileId: string;
};

export type CapturePhotoActorInterface = {
  /**
   * One `photo_decision` call with two questions over the photo. Throws
   * `AI_UNCONFIGURED` when no decider is installed, and any decider failure
   * as is (L5); the client then shows the ask (L46).
   */
  classify(
    ctx: Ctx,
    input: ClassifyCapturePhotoInput,
  ): Promise<CapturePhotoClassificationDto>;
};

/**
 * A request actor keyed by the viewer (L44), like `TasteActor`: it writes
 * nothing and refuses any caller but that viewer.
 */
export const CapturePhotoActorDescriptor: ActorDescriptor<CapturePhotoActorInterface> =
  {
    actorType: "CapturePhotoActor",
    category: "view",
    methods: {
      // A presign and download of the photo (`daprImageLoader`, 30 s cap)
      // before one decider call (p50 ~0.2 s, ~2.3 s under load).
      classify: { modelBacked: true, timeoutMs: 45_000 },
    },
  };

/** Keyed by the viewer, like every per-viewer actor (`tasteActorId`). */
export const capturePhotoActorId = (viewerId: string): string => viewerId;
