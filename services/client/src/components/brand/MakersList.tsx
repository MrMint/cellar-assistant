"use client";

import { AppBar } from "@/components/app/AppBar";
import { EmptyState } from "@/components/app/EmptyState";
import { Business, ChevronRight, ICON_STROKE } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { ListRow, Page } from "@/components/app/Page";
import { ShowMore } from "@/components/app/ShowMore";
import { ApiError } from "@/components/cellar-api/ApiError";
import { unwrapResult } from "@/lib/api/result";
import type { Page as ListPage } from "@/lib/paging/paged-connection";
import { toPage } from "@/lib/paging/paged-connection";
import { usePagedConnection } from "@/lib/paging/use-paged-connection";
import { BrandPlate } from "./BrandCard";
import { type MakerRow, makerRowFromCard } from "./makers";
import { BRANDS_PAGE_SIZE, BrandsListQuery } from "./queries";

/**
 * `/makers` (CEL-51, PAR-3, L19): every maker A→Z from `Query.brands`, a
 * page at a time ("Show more" reads the next keyset page). Each row is the
 * maker's monogram, name, kind and count, and opens its page. 5B's J-9 gives
 * it the board's look.
 */
export function MakersList({
  initialPage,
}: {
  initialPage: ListPage<MakerRow>;
}) {
  const list = usePagedConnection({
    query: BrandsListQuery,
    variables: (_args: null, after) => ({ first: BRANDS_PAGE_SIZE, after }),
    select: (data) => {
      const result = unwrapResult(data?.brands, "BrandConnection");
      return result.ok
        ? {
            ok: true,
            data: toPage(result.data, (edge) => makerRowFromCard(edge.node)),
          }
        : result;
    },
    initial: initialPage,
    initialArgs: null,
  });
  const rows = list.rows;
  const total = list.totalCount;

  return (
    <Page>
      <AppBar title="Makers" parent="/cellars" />
      {typeof total === "number" && total > 0 && (
        <p className="t-cap tabular m-0 text-ink-2">
          {total === 1 ? "1 maker" : `${total} makers`} · A to Z
        </p>
      )}
      {list.failure !== null && (
        <ApiError error={list.failure} title="Makers" />
      )}
      {rows.length === 0 && list.failure === null ? (
        <EmptyState
          illustration={<Business aria-hidden strokeWidth={ICON_STROKE} />}
          title="No makers yet"
          description="A maker shows here once something of theirs is added"
        />
      ) : (
        <div className="flex flex-col divide-y divide-line overflow-hidden rounded-lg bg-card">
          {rows.map((row) => (
            <ListRow
              key={row.id}
              data-maker-row={row.id}
              leading={
                <span className="relative block size-10 overflow-hidden rounded-sm">
                  <BrandPlate name={row.name} />
                </span>
              }
              title={
                <Link
                  href={row.href}
                  overlay
                  underline="none"
                  aria-label={row.label}
                  className="text-ink"
                >
                  {row.name}
                </Link>
              }
              description={row.description}
              trailing={
                <ChevronRight
                  aria-hidden
                  strokeWidth={ICON_STROKE}
                  className="size-5"
                />
              }
            />
          ))}
        </div>
      )}
      {list.hasNextPage && (
        <ShowMore
          pending={list.status === "loadingMore"}
          disabled={!list.canLoadMore}
          onClick={() => void list.loadMore()}
        />
      )}
    </Page>
  );
}
