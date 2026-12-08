import { notFound } from "next/navigation";
import { AddItemClient } from "@/components/cellar/AddItemClient";
import { canAddToCellar } from "@/components/cellar/adapter";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { ItemOnboarding } from "@/components/common/OnboardingWizard/ItemOnboarding";
import { CellarCardFragment, CellarHeaderQuery } from "@/lib/api/cellars";
import { readFragment } from "@/lib/api/graphql";
import { isNotFound, unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { draftIdFrom } from "@/lib/capture/draft-store";
import { getViewerId } from "@/utilities/auth-server";
import { loadAddableCellars } from "./addable-cellars";
import { CaptureClose, CaptureScope } from "./CaptureChrome";
import { CaptureCellarOwnerQuery } from "./queries";
import { NotYoursSheet } from "./which-one/NotYoursSheet";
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
    // ADD-30 (Capture-Camera `not-yours`): the cellar's page with its inert
    // cards behind, and a sheet over it offering the viewer's own cellar.
    const [owner, own] = await Promise.all([
      ownerName(cellarId),
      loadAddableCellars(),
    ]);
    return (
      <>
        <AddItemClient
          cellarId={cellarId}
          cellarName={cellar.name}
          canAdd={false}
        />
        <NotYoursSheet
          sheet={notYours({
            cellarName: cellar.name,
            ownerName: owner,
            own: own[0] ?? null,
            ...(chooseType && !typeExplicit ? {} : { type }),
          })}
          closeHref={`/cellars/${cellarId}`}
        />
      </>
    );
  }
  // ADD-29/H5-10: the camera fills the viewport to its foot in both themes
  // (no white band under the dock in light), dark while it has a picture.
  return (
    <CaptureScope slot="pinned-capture" className="-m-4 min-h-dvh p-4">
      <div className="mx-auto w-full max-w-[600px]">
        <ItemOnboarding
          type={type}
          typeExplicit={typeExplicit}
          chooseType={chooseType}
          cellarId={cellarId}
          cellarName={cellar.name}
          resumeId={draftIdFrom(typeof draft === "string" ? draft : undefined)}
          leading={<CaptureClose fallbackHref={`/cellars/${cellarId}`} />}
        />
      </div>
    </CaptureScope>
  );
}
