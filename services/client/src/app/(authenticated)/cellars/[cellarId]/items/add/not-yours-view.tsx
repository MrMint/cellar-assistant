import { loadAddableCellars } from "@/components/capture/addable-cellars";
import { CaptureCellarOwnerQuery } from "@/components/capture/queries";
import { NotYoursSheet } from "@/components/capture/which-one/NotYoursSheet";
import {
  type NotYours,
  notYours,
} from "@/components/capture/which-one/not-yours";
import { canAddToCellar } from "@/components/cellar/adapter";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { CellarCardFragment, CellarHeaderQuery } from "@/lib/api/cellars";
import { readFragment } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { getViewerId } from "@/utilities/auth-server";
import CellarItemsPage from "../page";
import { offeredCellar } from "./offer";

/**
 * F-28 (FI1-6, W1-12): ＋ on a cellar the viewer may not add to. The sheet's
 * words when the viewer may not add here; null when they may (or the cellar
 * cannot be read, which the capture page reports as it always has).
 */
export async function notYoursSheetFor(
  cellarId: string,
  /** The route's kind, carried to the camera when `?type=` fixed one. */
  type?: ApiItemType,
): Promise<NotYours | null> {
  const [header, viewerId] = await Promise.all([
    apiServerQuery(CellarHeaderQuery, { cellarId }),
    getViewerId(),
  ]);
  const result = unwrapResult(header.cellar, "Cellar");
  if (!result.ok) return null;
  const cellar = readFragment(CellarCardFragment, result.data);
  if (canAddToCellar(cellar, viewerId)) return null;
  const [owner, own] = await Promise.all([
    apiServerQuery(CaptureCellarOwnerQuery, { cellarId })
      .then((data) => {
        const read = unwrapResult(data.cellar, "Cellar");
        return read.ok ? (read.data.createdBy?.displayName ?? null) : null;
      })
      .catch(() => null),
    loadAddableCellars(),
  ]);
  return notYours({
    cellarName: cellar.name,
    ownerName: owner,
    own: offeredCellar(own),
    ...(type === undefined ? {} : { type }),
  });
}

/**
 * Capture-Camera `not-yours`: the friend's cellar page itself behind the
 * sheet (the sheet's scrim dims it), inert so nothing behind can be tapped,
 * not the old permission page with its kind cards.
 */
export function NotYoursOverCellar({
  cellarId,
  sheet,
}: {
  cellarId: string;
  sheet: NotYours;
}) {
  return (
    <>
      <div data-slot="not-yours-behind" inert>
        <CellarItemsPage
          params={Promise.resolve({ cellarId })}
          searchParams={Promise.resolve({})}
        />
      </div>
      <NotYoursSheet sheet={sheet} closeHref={`/cellars/${cellarId}`} />
    </>
  );
}
