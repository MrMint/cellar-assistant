import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { Link } from "@/components/app/Link";
import { itemTypeTokens, TypeGlyph } from "@/components/app/TypeChip";
import { loadWholeCellar } from "@/components/cellar/list/load";
import {
  arrange,
  arrangementOf,
  listSortOf,
  parseArrangement,
  shelfItemHref,
} from "@/components/cellar/list/model";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { isNotFound, unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { itemViewFromFragment } from "./adapter";
import { ItemPageQuery } from "./fragments";
import { ItemPageView, type SelectedBottle } from "./ItemPageView";
import { type PagerStop, shelfOrigin, shelfPager } from "./item-page-model";
import { loadItemPageData } from "./parts/load-item-page";

/**
 * The page's one `ItemPageQuery`, per request: `generateMetadata` and the
 * page both ask, and React's `cache` makes that one query (X21).
 */
const loadItemPage = cache((type: ApiItemType, itemId: string) =>
  apiServerQuery(ItemPageQuery, { itemId, type }),
);

/** A route's `searchParams`, as Next hands them over. */
export type RouteSearchParams = Promise<
  Record<string, string | string[] | undefined>
>;

// Every item and bottle route spreads this into `ItemPage` / `CellarItemPage`:
// `?from=`/`?sort=` (MC-pager) and `?list=` (FR-16) and `?photo=1` (H5-164).
export { shelfOrigin };

/** X21: the item's name as the document title; its type when unreadable. */
export async function itemPageMetadata(
  type: ApiItemType,
  itemId: string,
): Promise<Metadata> {
  const result = unwrapResult(
    (await loadItemPage(type, itemId)).item,
    "QueryItemSuccess",
  );
  return {
    title: result.ok
      ? itemViewFromFragment(result.data.data).name
      : itemTypeTokens[type].label,
  };
}

/**
 * `/{type}s/[itemId]` for all six types — and, since X09, the bottle route
 * too (`CellarItemPage` renders this with the bottle `selected`): one
 * `ItemPageQuery`, the adapter, one view. Client leaves mutate through URQL
 * and then `router.refresh()`, which re-runs this.
 *
 * `NotFoundError` (no such item, or not yours to see, §1.6) is the old
 * `notFound()`.
 */
export async function ItemPage({
  type,
  itemId,
  selected = null,
  parent = "/",
  from = null,
  sort = null,
  fromListId = null,
  startPhoto = false,
}: {
  type: ApiItemType;
  itemId: string;
  /** The list this was opened from (`?list=`, FR-16), else null. */
  fromListId?: string | null;
  /** `?photo=1` (H5-164): the plate's camera opens on arrival. */
  startPhoto?: boolean;
  /** The bottle a bottle URL names. */
  selected?: SelectedBottle | null;
  /** Back's target on a cold deep link: Home, or the bottle's cellar. */
  parent?: string;
  /** MC-pager: the shelf a tile opened this from (`?from=`)… */
  from?: string | null;
  /** …and its order (`?sort=`). Without `from`, no pager. */
  sort?: string | null;
}) {
  const loaded = await loadItemPageData(
    apiServerQuery,
    type,
    itemId,
    await loadItemPage(type, itemId),
  );
  if (!loaded.ok) {
    if (isNotFound(loaded.error)) notFound();
    return (
      <p role="alert" className="t-body text-destructive">
        {loaded.error.message}
      </p>
    );
  }
  return (
    <ItemPageView
      {...loaded.data}
      selected={selected}
      parent={parent}
      fromListId={fromListId}
      startPhoto={startPhoto}
      foot={
        from === null || from === "" ? null : (
          // The shelf is read whole; the page does not wait for it.
          <Suspense fallback={null}>
            <ItemPager
              cellarId={from}
              sort={sort}
              itemId={itemId}
              bottleId={selected?.id ?? null}
            />
          </Suspense>
        )
      }
    />
  );
}

/**
 * RSH-10 (MC-pager): the foot's Previous / Next through the shelf this item
 * was opened from — the shelf's own read (`loadWholeCellar`, in cellar) in
 * the shelf's own order (`arrange`), so "20 of 26" is the tile you tapped.
 * Draws nothing when the shelf can't be read or no longer holds this item.
 */
export async function ItemPager({
  cellarId,
  sort,
  itemId,
  bottleId,
}: {
  cellarId: string;
  sort: string | null;
  itemId: string;
  bottleId: string | null;
}) {
  const arrangement = parseArrangement(sort);
  const whole = await loadWholeCellar(cellarId, {
    search: "",
    status: "in-cellar",
    sort: listSortOf(arrangement),
  });
  if (!whole.ok) return null;
  const pager = shelfPager(
    arrange(whole.bottles, arrangement),
    { itemId, bottleId },
    (href) => shelfItemHref(href, cellarId, arrangement),
    arrangementOf(arrangement).short,
  );
  if (pager === null) return null;
  return <ItemPagerView {...pager} />;
}

/** The pager as drawn (Cellar-flow `item-more`): a count line, two tiles. */
export function ItemPagerView({
  line,
  previous,
  next,
}: {
  line: string;
  previous: PagerStop | null;
  next: PagerStop | null;
}) {
  return (
    <nav
      aria-label="This shelf"
      data-testid="item-pager"
      className="flex flex-col gap-2 pt-2"
    >
      <p className="t-micro tabular text-ink-2">{line}</p>
      <div className="grid grid-cols-2 gap-3">
        {previous === null ? (
          <span />
        ) : (
          <PagerTile stop={previous} word="Previous" />
        )}
        {next === null ? <span /> : <PagerTile stop={next} word="Next" />}
      </div>
    </nav>
  );
}

function PagerTile({
  stop,
  word,
}: {
  stop: PagerStop;
  word: "Previous" | "Next";
}) {
  return (
    <Link
      href={stop.href}
      aria-label={`${word} item: ${stop.name}`}
      className="flex h-[66px] min-w-0 items-center gap-2.5 overflow-hidden rounded-lg bg-card pr-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:bg-raised"
    >
      <span className="relative flex size-16 shrink-0 items-center justify-center overflow-hidden bg-raised">
        {stop.photoUrl === null ? (
          <TypeGlyph type={stop.type} className="size-7 text-glyph" />
        ) : (
          // biome-ignore lint/performance/noImgElement: a 64 px thumb of a presigned URL; next/image would re-sign it.
          <img
            src={stop.photoUrl}
            alt=""
            className="absolute inset-0 size-full object-cover"
          />
        )}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="t-micro text-ink-2">{word}</span>
        <span className="t-cap line-clamp-2 text-ink">{stop.name}</span>
      </span>
    </Link>
  );
}
