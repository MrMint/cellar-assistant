/**
 * Capture-Place `resume-failed` (H5-3): a To finish row whose read failed
 * reopens as `Couldn't read this label`, with `Try again` and `Type it`.
 * Plain functions (`resume-failed.test.ts`).
 */
import type { ApiItemType } from "@/components/cellar-api/itemTypes";

export type FailedDraft = {
  id: string;
  itemType: ApiItemType;
  /** Its own cellar: the bottle still goes there. */
  cellarId: string | null;
  /** The stored label photo, when the session kept one. */
  imageId: string | null;
};

/**
 * - `Try again`: the stored label read afresh in a new session
 *   (`/add?retry=<file>`), into the draft's own cellar; the failed one
 *   then counts as retried and leaves To finish. Absent without a photo.
 * - `Type it`: the same draft reopened, so it is typed in with its photo
 *   kept (`/add?draft=<id>`).
 */
export const failedDraftDoors = (
  draft: FailedDraft,
): { retryHref?: string; typeHref: string } => {
  const type = new URLSearchParams({
    draft: draft.id,
    type: draft.itemType,
  });
  if (draft.imageId === null) return { typeHref: `/add?${type.toString()}` };
  const retry = new URLSearchParams({
    retry: draft.imageId,
    type: draft.itemType,
  });
  if (draft.cellarId !== null) retry.set("cellar", draft.cellarId);
  return {
    retryHref: `/add?${retry.toString()}`,
    typeHref: `/add?${type.toString()}`,
  };
};
