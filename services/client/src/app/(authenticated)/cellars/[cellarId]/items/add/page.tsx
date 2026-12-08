import type { Metadata } from "next";
import { PinnedCellarCapture } from "@/components/capture/PinnedCellarCapture";
import {
  type ApiItemType,
  ITEM_TYPES,
} from "@/components/cellar-api/itemTypes";
import { NotYoursOverCellar, notYoursSheetFor } from "./not-yours-view";

export const metadata: Metadata = { title: "Add a bottle" };

/**
 * `/cellars/[cellarId]/items/add` — the capture surface (X05) filing into
 * this cellar: one camera, the type defaulted to the last used. A viewer who
 * may not add here gets the not-yours sheet over the cellar's own page
 * (F-28), never a camera and never the old permission page.
 */
export default async function Add({
  params,
  searchParams,
}: {
  params: Promise<{ cellarId: string }>;
  searchParams: Promise<{
    draft?: string | string[];
    type?: string | string[];
  }>;
}) {
  const { cellarId } = await params;
  const { draft, type } = await searchParams;
  const explicit =
    typeof type === "string" &&
    (ITEM_TYPES as readonly string[]).includes(type);
  const sheet = await notYoursSheetFor(
    cellarId,
    explicit ? (type as ApiItemType) : undefined,
  );
  if (sheet !== null) {
    return <NotYoursOverCellar cellarId={cellarId} sheet={sheet} />;
  }
  return (
    <PinnedCellarCapture
      cellarId={cellarId}
      type={explicit ? (type as ApiItemType) : "WINE"}
      typeExplicit={explicit}
      chooseType
      draft={draft}
    />
  );
}
