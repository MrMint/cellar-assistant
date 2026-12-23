/**
 * The label photo of a draft a batch puts in (R-333): on the drink with its
 * bottles, and out again with them.
 */
import {
  BATCH_FOLLOW_UP_DELAY_MS,
  type BatchRun,
  type ClaimedDraft,
  type Ctx,
  ItemActorDescriptor,
  type ItemRef,
  itemActorId,
  userCtx,
} from "@cellar-assistant/contracts";
import { cellarItems, itemImage } from "@cellar-assistant/db";
import { and, desc, eq, notExists, or } from "@cellar-assistant/db/orm";
import { derivedUuid } from "../derived-uuid.ts";
import { ARCS } from "../item-arcs.ts";
import { correlationId } from "../telemetry.ts";
import type { BatchDeps } from "./index.ts";

/** The runner as themselves, for a method that acts as its viewer (LB19). */
export const userOf = (ctx: Ctx, actorUserId: string): Ctx =>
  userCtx(actorUserId, correlationId(ctx));

/** The photo a batch gives a drink: the same one, however often it is asked. */
const labelImageId = (batchId: string, item: ItemRef, fileId: string): string =>
  derivedUuid(batchId, `${itemActorId(item)}\0${fileId}`);

/**
 * The claim with its draft's label on the drink, public, and shown by its
 * bottles, as the add form does it (R-333). A drink that has this very photo
 * keeps the one it has. The bottle matters more than its picture, so whatever
 * goes wrong here is logged and the bottles go in without.
 */
export const withLabel = async (
  deps: BatchDeps,
  { ctx, batchId, actorUserId }: BatchRun,
  claimed: ClaimedDraft,
): Promise<ClaimedDraft> => {
  const { item, labelFileId } = claimed;
  if (labelFileId == null) return claimed;
  const shown = (displayImageId: string): ClaimedDraft => ({
    ...claimed,
    bottle: { ...claimed.bottle, displayImageId },
  });
  try {
    const [there] = await deps.db
      .select({ id: itemImage.id })
      .from(itemImage)
      .where(
        and(
          ARCS.itemImage.where(item),
          eq(itemImage.fileId, labelFileId),
          or(eq(itemImage.userId, actorUserId), eq(itemImage.isPublic, true)),
        ),
      )
      .orderBy(desc(itemImage.createdAt), itemImage.id)
      .limit(1);
    if (there !== undefined) return shown(there.id);
    const { id } = await deps
      .actors(userOf(ctx, actorUserId))(ItemActorDescriptor, itemActorId(item))
      .attachImage({
        fileId: labelFileId,
        imageId: labelImageId(batchId, item, labelFileId),
        isPublic: true,
        followUpDelayMs: BATCH_FOLLOW_UP_DELAY_MS,
      });
    return shown(id);
  } catch (error) {
    console.warn(
      `[batch ${batchId}] no label photo on ${itemActorId(item)}:`,
      error instanceof Error ? error.message : error,
    );
    return claimed;
  }
};

/**
 * What the batch gave the catalog for one draft, taken out again once its
 * bottles are: the drink it made, with its photo, or the photo alone where the
 * drink was there already. A drink somebody has used since stays, quietly
 * (D10), and so does a photo another bottle shows.
 */
export const takeBackDrink = async (
  deps: BatchDeps,
  { ctx, batchId, actorUserId }: BatchRun,
  created: ItemRef | null,
  labelFileId: string | null,
): Promise<void> => {
  if (created !== null) {
    await deps
      .actors(ctx)(ItemActorDescriptor, itemActorId(created))
      .takeBackCreated({
        actorUserId,
        imageId:
          labelFileId === null
            ? null
            : labelImageId(batchId, created, labelFileId),
      });
    return;
  }
  if (labelFileId == null) return;
  const photos = await deps.db
    .select()
    .from(itemImage)
    .where(
      and(
        eq(itemImage.fileId, labelFileId),
        eq(itemImage.userId, actorUserId),
        notExists(
          deps.db
            .select({ id: cellarItems.id })
            .from(cellarItems)
            .where(eq(cellarItems.displayImageId, itemImage.id)),
        ),
      ),
    );
  for (const photo of photos) {
    const item = ARCS.itemImage.refOf(photo);
    if (item === null || photo.id !== labelImageId(batchId, item, labelFileId))
      continue;
    await deps
      .actors(userOf(ctx, actorUserId))(ItemActorDescriptor, itemActorId(item))
      .detachImage(photo.id);
  }
};
