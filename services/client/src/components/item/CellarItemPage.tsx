import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { itemTypeTokens } from "@/components/app/TypeChip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { isNotFound, unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import {
  cellarBottleForId,
  cellarItemRedirect,
  isCellarOwner,
  yourBottleFromNode,
} from "./adapter";
import {
  CellarBottleForQuery,
  CellarItemPageQuery,
  MovedBottleQuery,
} from "./fragments";
import { ItemPage, itemPageMetadata } from "./ItemPage";

/** One `CellarItemPageQuery` per request, for the page and its title (X21). */
const loadCellarItemPage = cache((cellarId: string, bottleId: string) =>
  apiServerQuery(CellarItemPageQuery, { cellarId, bottleId }),
);

/** ITEM-5: the cellar of the viewer's own that holds this bottle now. */
async function findMovedBottle(bottleId: string) {
  const mine = unwrapResult(
    (await apiServerQuery(MovedBottleQuery, { bottleId })).myCellars,
    "CellarConnection",
  );
  if (!mine.ok) return null;
  for (const { node } of mine.data.edges) {
    if (node.item != null) {
      return {
        cellarId: node.id,
        id: node.item.id,
        itemType: node.item.item.type,
      };
    }
  }
  return null;
}

/**
 * X21: the bottle's item name as the document title — the item page's own
 * (cached) read, since X09 renders that page; its type when the id is not a
 * bottle here (the page redirects on, and the next page names it).
 */
export async function cellarItemPageMetadata(
  type: ApiItemType,
  cellarId: string,
  id: string,
): Promise<Metadata> {
  const cellar = unwrapResult(
    (await loadCellarItemPage(cellarId, id)).cellar,
    "Cellar",
  );
  const bottle = cellar.ok ? (cellar.data.item ?? null) : null;
  return bottle === null
    ? { title: itemTypeTokens[type].label }
    : itemPageMetadata(type, bottle.item.id);
}

/**
 * `/cellars/[cellarId]/{type}s/[id]` for all six types — one **bottle**.
 *
 * X09: the bottle route *is* the item page now, with this bottle selected —
 * the URL keeps its meaning (D-gating answer 1: a bottle id means a bottle;
 * decision 1: the id is a `cellar_items.id`), so every link and bookmark
 * minted for the old bottle page still opens it, and Back still goes to the
 * cellar. What used to be a second, different page is the item's page with
 * the bottle marked in "Your bottles", its level inline, its photo in the
 * hero, and "Delete bottle" in `⋯`.
 *
 * An id that is not a bottle of this type here goes through
 * `cellarItemRedirect`, as before: a bottle of another type to its own
 * segment, a catalog item id with one bottle here (`Cellar.bottleFor`) to
 * that bottle, anything else to the item page.
 */
export async function CellarItemPage({
  type,
  cellarId,
  id,
  from = null,
  sort = null,
  fromListId = null,
  startPhoto = false,
}: {
  type: ApiItemType;
  cellarId: string;
  id: string;
  /** MC-pager: the shelf a tile opened this from, and its order. */
  from?: string | null;
  sort?: string | null;
  /** The list this was opened from (`?list=`, FR-16), else null. */
  fromListId?: string | null;
  /** `?photo=1` (H5-164): the plate's camera opens on arrival. */
  startPhoto?: boolean;
}) {
  const data = await loadCellarItemPage(cellarId, id);
  const cellarResult = unwrapResult(data.cellar, "Cellar");
  if (!cellarResult.ok) {
    if (isNotFound(cellarResult.error)) notFound();
    return (
      <p role="alert" className="t-body text-destructive">
        {cellarResult.error.message}
      </p>
    );
  }
  const cellar = cellarResult.data;
  const bottle = cellar.item ?? null;

  let bottleForId: string | null = null;
  let movedTo: { cellarId: string; id: string; itemType: ApiItemType } | null =
    null;
  if (bottle === null) {
    const lookup = await apiServerQuery(CellarBottleForQuery, {
      cellarId,
      itemId: id,
      type,
    });
    const found = unwrapResult(lookup.cellar, "Cellar");
    bottleForId = found.ok
      ? cellarBottleForId(found.data, data.me?.id ?? null)
      : null;
    if (bottleForId === null) movedTo = await findMovedBottle(id);
  }

  const target = cellarItemRedirect({
    cellarId,
    type,
    id,
    bottle:
      bottle === null ? null : { id: bottle.id, itemType: bottle.item.type },
    bottleForId,
    movedTo,
  });
  if (target !== null) redirect(target);
  if (bottle === null) notFound();

  const viewerId = data.me?.id ?? null;
  return (
    <ItemPage
      type={type}
      itemId={bottle.item.id}
      parent={`/cellars/${cellarId}/items`}
      from={from}
      sort={sort}
      fromListId={fromListId}
      startPhoto={startPhoto}
      selected={{
        ...yourBottleFromNode({ ...bottle, cellarId }, cellar.name),
        isOwner: isCellarOwner(cellar, viewerId),
        // F-208: a visitor's card counts the sealed ones ("2 sealed").
        sealedHere: bottle.sealedHere,
        // F-199: a visitor's card names whose cellar it is.
        owner:
          cellar.createdBy == null
            ? null
            : {
                displayName: cellar.createdBy.displayName ?? null,
                avatarUrl: cellar.createdBy.avatarUrl ?? null,
              },
        displayImage:
          bottle.displayImage === null || bottle.displayImage === undefined
            ? null
            : {
                url: bottle.displayImage.file.url,
                placeholder: bottle.displayImage.placeholder ?? null,
              },
      }}
    />
  );
}
