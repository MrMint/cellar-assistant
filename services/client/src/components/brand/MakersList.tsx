"use client";

import { useState } from "react";
import { useQuery } from "urql";
import { AppBar } from "@/components/app/AppBar";
import { EmptyState } from "@/components/app/EmptyState";
import { Business, ChevronRight, ICON_STROKE } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { ListRow, Page } from "@/components/app/Page";
import { ShowMore } from "@/components/app/ShowMore";
import { ApiError } from "@/components/cellar-api/ApiError";
import { SearchField } from "@/components/shell/SearchField";
import { Button } from "@/components/ui/button";
import { unwrapResult } from "@/lib/api/result";
import type { Page as ListPage } from "@/lib/paging/paged-connection";
import { toPage } from "@/lib/paging/paged-connection";
import { usePagedConnection } from "@/lib/paging/use-paged-connection";
import {
  byMostItems,
  type MakerRow,
  makerRowFromCard,
  makersCountLine,
  withItems,
} from "./makers";
import {
  BRAND_SEARCH_PAGE_SIZE,
  BRANDS_PAGE_SIZE,
  BrandsListQuery,
  BrandsSearchQuery,
} from "./queries";

/**
 * `/makers` (CEL-51, PAR-3, L19): every maker from `Query.brands`, the most
 * items first and ties A to Z (L39), a page at a time ("Show more" reads the
 * next keyset page). "Search makers" narrows it through `brandSearch`, its
 * matches in the same order. Each row is the maker's two-letter monogram,
 * name, kind and count, and opens its page. 5B's J-9 gives it the board's
 * look.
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
  const [term, setTerm] = useState("");
  const searching = term !== "";
  const [search] = useQuery({
    query: BrandsSearchQuery,
    variables: {
      term,
      limit: BRAND_SEARCH_PAGE_SIZE,
      first: BRAND_SEARCH_PAGE_SIZE,
      after: null,
    },
    pause: !searching,
  });
  const found = unwrapResult(search.data?.brandSearch, "BrandSearchConnection");
  const matches =
    searching && found.ok
      ? withItems(
          byMostItems(
            found.data.edges.map(({ node }) => makerRowFromCard(node.brand)),
          ),
        )
      : [];
  const searchFailure =
    searching && !found.ok && search.data !== undefined ? found.error : null;
  const rows = searching ? matches : withItems(list.rows);
  const countLine = searching
    ? search.fetching
      ? null
      : makersCountLine(matches.length, true)
    : makersCountLine(list.totalCount ?? null, false);

  return (
    <Page>
      <AppBar title="Makers" parent="/cellars" />
      {countLine !== null && (
        <p className="t-body tabular -mt-2 mb-0 text-ink-2">{countLine}</p>
      )}
      <SearchField
        placeholder="Search makers"
        aria-label="Search makers"
        debounceTimeout={300}
        onDebounced={(value: string) => setTerm(value.trim())}
        searching={searching && search.fetching}
      />
      {!searching && list.failure !== null && (
        <ApiError error={list.failure} title="Makers" />
      )}
      {searchFailure !== null && (
        <ApiError error={searchFailure} title="Makers" />
      )}
      {rows.length === 0 ? (
        searching ? (
          !search.fetching &&
          searchFailure === null && (
            <p className="t-body m-0 py-4 text-center text-ink-2">
              No maker matches “{term}”
            </p>
          )
        ) : (
          list.failure === null && (
            <EmptyState
              illustration={<Business aria-hidden strokeWidth={ICON_STROKE} />}
              title="No makers yet"
              description="A maker shows here once something of theirs is added"
              action={
                <Button asChild>
                  <Link href="/add" underline="none">
                    Add an item
                  </Link>
                </Button>
              }
            />
          )
        )
      ) : (
        <div className="flex flex-col divide-y divide-line overflow-hidden rounded-lg bg-card">
          {rows.map((row) => (
            <ListRow
              key={row.id}
              data-maker-row={row.id}
              leading={
                <span
                  aria-hidden
                  data-slot="maker-mark"
                  className="t-head flex size-10 shrink-0 select-none items-center justify-center rounded-full bg-sel text-ink"
                >
                  {row.mark}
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
      {!searching && list.hasNextPage && (
        <ShowMore
          pending={list.status === "loadingMore"}
          disabled={!list.canLoadMore}
          onClick={() => void list.loadMore()}
        />
      )}
    </Page>
  );
}
