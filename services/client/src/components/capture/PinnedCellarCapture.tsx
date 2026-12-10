import { notFound } from "next/navigation";
import { NotYoursOverCellar } from "@/app/(authenticated)/cellars/[cellarId]/items/add/not-yours-view";
import { canAddToCellar } from "@/components/cellar/adapter";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { CellarCardFragment, CellarHeaderQuery } from "@/lib/api/cellars";
import { readFragment } from "@/lib/api/graphql";
import { isNotFound, unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { draftIdFrom } from "@/lib/capture/draft-store";
import { getViewerId } from "@/utilities/auth-server";
import { loadAddableCellars } from "./addable-cellars";
import { DesktopBatchAdd } from "./batch/BatchAdd";
import { CaptureSurface } from "./CaptureSurface";
import { CaptureCellarOwnerQuery } from "./queries";
import { notYours } from "./which-one/not-yours";

/** The cellar's keeper's name; null when it cannot be read. */
async function ownerName(cellarId: string): Promise<string | null> {
  try {
    const data = await apiServerQuery(CaptureCellarOwnerQuery, { cellarId });
    const result = unwrapResult(data.cellar, "Cellar");
    return result.ok ? (result.data.createdBy?.displayName ?? null) : null;
  } catch {
    return null;
  }
}

/**
 * A cellar's own add pages — `/cellars/[id]/items/add` (the type picked on
 * the page, last used first) and the six per-type routes
 * (`/cellars/[id]/wines/add`, the type fixed) — as one server component.
 *
 * Every one of them reads the cellar first, so the success sheet says
 * "… is in Home Cellar" rather than "… is in your cellar" (X05's per-type
 * routes never had the name), a cellar that does not exist is a 404, and a
 * viewer who may not add here gets the old note instead of a camera. Close
 * goes back to the cellar on a cold open.
 */
export async function PinnedCellarCapture({
  cellarId,
  type,
  chooseType = false,
  typeExplicit = false,
  draft,
}: {
  cellarId: string;
  type: ApiItemType;
  /** `/items/add`: the person picks the type. */
  chooseType?: boolean;
  /** `type` came from `?type=`, so the last used does not replace it. */
  typeExplicit?: boolean;
  /** `?draft=`, as given. */
  draft?: string | string[];
}) {
  // The viewer's id from the request's token (C3), not a `Viewer` query.
  const [header, viewerId] = await Promise.all([
    apiServerQuery(CellarHeaderQuery, { cellarId }),
    getViewerId(),
  ]);

  const result = unwrapResult(header.cellar, "Cellar");
  if (!result.ok) {
    if (isNotFound(result.error)) notFound();
    return (
      <p role="alert" className="t-body text-danger">
        {result.error.message}
      </p>
    );
  }
  const cellar = readFragment(CellarCardFragment, result.data);

  if (!canAddToCellar(cellar, viewerId)) {
    // ADD-30 (Capture-Camera `not-yours`): a sheet offering the viewer's own
    // cellar, over the cellar's page.
    const [owner, own] = await Promise.all([
      ownerName(cellarId),
      loadAddableCellars(),
    ]);
    // F-28: the friend's cellar page itself, inert, behind the sheet.
    return (
      <NotYoursOverCellar
        cellarId={cellarId}
        sheet={notYours({
          cellarName: cellar.name,
          ownerName: owner,
          // FR-27: the board offers the viewer's home cellar.
          own: own.find((mine) => mine.home === true) ?? own[0] ?? null,
          ...(chooseType && !typeExplicit ? {} : { type }),
        })}
      />
    );
  }
  // FI1-17/H5-69: the same camera as ＋'s, mode row and all, filed into
  // this cellar; `CaptureSurface` is the dark, full-height scope.
  const resumeId = draftIdFrom(typeof draft === "string" ? draft : undefined);
  const camera = (
    <CaptureSurface
      type={type}
      typeExplicit={typeExplicit}
      pinned={{ cellarId, cellarName: cellar.name, chooseType }}
      closeHref={`/cellars/${cellarId}`}
      resumeId={resumeId}
    />
  );
  // DSA-16/DSA-53: from `md` up, the drop zone and the batch run instead of
  // the full-bleed camera; a draft being finished keeps its form.
  return resumeId === undefined ? (
    <DesktopBatchAdd cellarId={cellarId} cellarName={cellar.name}>
      {camera}
    </DesktopBatchAdd>
  ) : (
    camera
  );
}
