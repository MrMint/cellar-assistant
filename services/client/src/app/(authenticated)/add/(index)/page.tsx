import type { Metadata } from "next";
import {
  NotYoursOverCellar,
  notYoursSheetFor,
} from "@/app/(authenticated)/cellars/[cellarId]/items/add/not-yours-view";
import {
  addCarriesWork,
  barcodeInHand,
  wantsToTry,
} from "@/components/capture/add/cold-add";
import {
  foreignCellarParam,
  loadAddableCellars,
} from "@/components/capture/addable-cellars";
import { CaptureSurface } from "@/components/capture/CaptureSurface";
import { CapturePlaceNameQuery } from "@/components/capture/queries";
import {
  type ApiItemType,
  ITEM_TYPES,
} from "@/components/cellar-api/itemTypes";
import { unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { BACK_LABEL_PARAM, wantsBackLabel } from "@/lib/capture/back-label";
import { CAPTURE_MODES, type CaptureMode } from "@/lib/capture/capture-prefs";
import { draftIdFrom } from "@/lib/capture/draft-store";
import { photoTokenFrom } from "@/lib/capture/photo-handoff";
import { PhoneOnly } from "./PhoneOnly";

export const metadata: Metadata = { title: "Add a bottle" };

/**
 * `/add` — the capture surface behind ＋ (X06): the camera, full screen, with
 * Bottle · Menu · Recipe opening on the last mode used. `?mode=` and `?type=`
 * are an entry's explicit asks; `?draft=` reopens a bottle's read left
 * running in the background; `?photo=` carries in a photo taken elsewhere
 * (photo search's fallback, a label read that said "menu"); `?place=` is
 * where ＋ was pressed (`&at=page`: on that place's own page, or Home's "Rate
 * a drink here", so Label names it too); `?back=1` beside `?draft=`
 * opens that draft's back-label camera (H5-5, To finish's `Back label`);
 * `?cellar=none&want=1` adds a drink to Want to try, in no cellar (H-47);
 * `?barcode=` is a code Search didn't know, saved with the drink (H-78).
 */
const one = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

/**
 * `?place=<id>` (HOM-52, addctx's ＋): the place, read as the viewer, for
 * the "At <place>" chip. Anything that does not read as a place the viewer
 * can see is no place.
 */
async function contextPlace(
  id: string | undefined,
): Promise<{ id: string; name: string } | undefined> {
  if (id === undefined || id.trim() === "") return undefined;
  try {
    const data = await apiServerQuery(CapturePlaceNameQuery, { placeId: id });
    const result = unwrapResult(data.place, "Place");
    return result.ok
      ? { id: result.data.id, name: result.data.name }
      : undefined;
  } catch {
    return undefined;
  }
}

export default async function AddPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const type = one(params.type);
  const mode = one(params.mode);
  const [cellars, place] = await Promise.all([
    loadAddableCellars(),
    contextPlace(one(params.place)),
  ]);
  const explicit =
    type !== undefined && (ITEM_TYPES as readonly string[]).includes(type);
  // H5-136: a friend's cellar in `?cellar=` is the not-yours sheet over that
  // cellar (F-28), never a camera that silently files elsewhere.
  const want = wantsToTry((name) => one(params[name]));
  const foreign = want
    ? undefined
    : foreignCellarParam(one(params.cellar), cellars);
  if (foreign !== undefined) {
    const sheet = await notYoursSheetFor(
      foreign,
      explicit ? (type as ApiItemType) : undefined,
    );
    if (sheet !== null) {
      return <NotYoursOverCellar cellarId={foreign} sheet={sheet} />;
    }
  }
  // L22: from `md` up the shell opens the Add dialog over the page instead,
  // unless the URL carries work only this surface resumes (F-10).
  return (
    <PhoneOnly everyWidth={addCarriesWork((name) => one(params[name]))}>
      <CaptureSurface
        type={explicit ? (type as ApiItemType) : "WINE"}
        typeExplicit={explicit}
        mode={
          mode !== undefined &&
          (CAPTURE_MODES as readonly string[]).includes(mode)
            ? (mode as CaptureMode)
            : undefined
        }
        cellars={cellars}
        resumeId={draftIdFrom(one(params.draft))}
        // Checked against `cellars` where it is used: anything else is ignored.
        resumeCellarId={one(params.cellar)}
        photoToken={photoTokenFrom(params.photo)}
        contextPlace={place}
        fromPlacePage={one(params.at) === "page"}
        want={want}
        barcode={barcodeInHand((name) => one(params[name]))}
        {...(want ? { closeHref: "/want-to-try" } : {})}
        // A failed read's stored label (To finish's `Try again`); the server
        // reads only a file the viewer may use.
        retryFileId={draftIdFrom(one(params.retry))}
        // To finish's `Retake` (F-178): the failed draft the shot replaces,
        // dropped once the shot is sent. Only the owner's own (server check).
        replaces={draftIdFrom(one(params.replaces))}
        openBackLabel={wantsBackLabel(params[BACK_LABEL_PARAM])}
      />
    </PhoneOnly>
  );
}
