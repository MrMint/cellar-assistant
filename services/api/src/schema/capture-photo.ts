/**
 * Decisions D.3: `classifyCapturePhoto`, the photo router. One model call
 * (`photo_decision`) through `CapturePhotoActor`, keyed by the session's own
 * id, so nothing in `args` can address another viewer's actor; the actor
 * checks the file with `FileActor.verify` before reading a byte, and a file
 * that is not the caller's is refused there.
 *
 * A null `kind` or `itemType` means the decider was not sure; `OTHER` at any
 * confidence is met the same way: the client asks the person (L46, L47). The
 * confidences are for the client's logic and are never shown as numbers.
 *
 * Refused with `AI_UNCONFIGURED` while `viewer.aiCapabilities.photoRouting`
 * is false, before any actor reads the photo. Writes nothing.
 */
import type { CapturePhotoClassificationDto } from "@cellar-assistant/contracts";
import {
  CAPTURE_PHOTO_KINDS,
  CapturePhotoActorDescriptor,
  ConflictError,
  capturePhotoActorId,
  ForbiddenError,
  UserActorDescriptor,
} from "@cellar-assistant/contracts";
import { builder } from "./builder.ts";
import { ItemTypeEnum } from "./item.ts";

const CapturePhotoKindEnum = builder.enumType("CapturePhotoKind", {
  description: "What a captured photo shows.",
  values: CAPTURE_PHOTO_KINDS,
});

const CapturePhotoClassificationType = builder
  .objectRef<CapturePhotoClassificationDto>("CapturePhotoClassification")
  .implement({
    description:
      "What a captured photo shows. A null `kind` or `itemType` means not " +
      "sure: ask the person. So does `OTHER`, at any confidence; it is " +
      "never a dead end. Confidences are for logic, never shown.",
    fields: (t) => ({
      kind: t.field({
        type: CapturePhotoKindEnum,
        nullable: true,
        resolve: (classification) => classification.kind,
      }),
      itemType: t.field({
        type: ItemTypeEnum,
        nullable: true,
        description: "For a label: which kind of drink. Null when not sure.",
        resolve: (classification) => classification.itemType,
      }),
      kindConfidence: t.exposeFloat("kindConfidence", {
        description: "0–1.",
      }),
      itemTypeConfidence: t.exposeFloat("itemTypeConfidence", {
        description: "0–1.",
      }),
    }),
  });

builder.mutationField("classifyCapturePhoto", (t) =>
  t.field({
    type: CapturePhotoClassificationType,
    description:
      "Decisions D.3: sort a captured photo into label, menu or recipe " +
      "before reading it. A model call (`photo_decision`); writes nothing. " +
      "The file must be one the caller may read. `AI_UNCONFIGURED` while " +
      "`viewer.aiCapabilities.photoRouting` is false.",
    errors: {},
    args: {
      fileId: t.arg.id({
        required: true,
        description: "The uploaded photo's file id.",
      }),
    },
    resolve: async (_root, args, context) => {
      const viewerId = context.ctx.viewerId;
      if (viewerId === null)
        throw new ForbiddenError("sign in to sort a photo");
      const capabilities = await context
        .actor(UserActorDescriptor, viewerId)
        .aiCapabilities();
      if (!capabilities.photoRouting) {
        throw new ConflictError(
          "photo routing is not available on this deployment",
          "AI_UNCONFIGURED",
        );
      }
      return context
        .actor(CapturePhotoActorDescriptor, capturePhotoActorId(viewerId))
        .classify({ fileId: String(args.fileId) });
    },
  }),
);
