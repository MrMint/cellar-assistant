/**
 * The photo router's answer: what a captured photo shows (decisions build,
 * part D.3). Stub landed by the lead; `labelread` owns this file and adds the
 * `CapturePhotoActor` descriptor.
 *
 * A `null` kind or item type means the decider was not sure enough (below
 * its 0.9 floor), and the client asks the person. The confidences are for
 * logic only and are never shown as numbers (`FIELD_CONFIDENCES`).
 */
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
