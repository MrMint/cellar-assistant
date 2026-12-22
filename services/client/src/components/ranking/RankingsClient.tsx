"use client";

import { usePathname, useSearchParams } from "next/navigation";
import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useOptimistic,
} from "react";
import { useQuery } from "urql";
import { ErrorState } from "@/components/app/EmptyState";
import { PersonAdd, Search } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { Page } from "@/components/app/Page";
import { CountFilters } from "@/components/app/parts/CountStrip";
import { StarGlyph } from "@/components/app/parts/Stars";
import { SegmentedControl } from "@/components/app/SegmentedControl";
import { useNavigate } from "@/components/app/useNavigate";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import {
  PinnedEmpty,
  PinnedHeader,
  PinnedList,
} from "@/components/favorites/pinned";
import {
  groupByStars,
  itemPinnedRow,
  kindCells,
} from "@/components/favorites/pinned-rows";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { unwrapResult } from "@/lib/api/result";
import { pageOf } from "@/lib/paging/paged-connection";
import { usePagedConnection } from "@/lib/paging/use-paged-connection";
import { useTypesFilterState } from "@/utilities/hooks";
import {
  RANKING_SEGMENTS,
  type RankingGridRow,
  type RankingSegment,
  rankingCountLine,
  rankingRowFromEntry,
  rankingsEmptyState,
  scopeOfSegment,
  segmentFromParam,
} from "./adapter";
import {
  GetRankingCountsQuery,
  GetRankingFriendsQuery,
  GetRankingsQuery,
  RANKINGS_CAP,
  RANKINGS_PAGE_SIZE,
} from "./fragments";

type Filters = { segment: RankingSegment; types: string };

const filtersKey = (filters: Filters) => `${filters.segment}|${filters.types}`;

const COUNT_FIELD = {
  BEER: "beer",
  WINE: "wine",
  SPIRIT: "spirit",
  COFFEE: "coffee",
  TEA: "tea",
  SAKE: "sake",
} as const satisfies Record<ApiItemType, string>;

/**
 * `?scope=` (me · friends · everyone; absent is Me), with the segment lit
 * the moment it is tapped rather than when the URL catches up.
 */
function useRankingSegment(): [RankingSegment, (next: RankingSegment) => void] {
  const navigate = useNavigate();
  const pathname = usePathname() ?? "/rankings";
  const searchParams = useSearchParams();
  const fromUrl = segmentFromParam(searchParams?.get("scope"));
  const [segment, setOptimistic] = useOptimistic(fromUrl);
  const setSegment = useCallback(
    (next: RankingSegment) => {
      const params = new URLSearchParams(searchParams?.toString() ?? "");
      if (next === "me") params.delete("scope");
      else params.set("scope", next);
      const query = params.toString();
      startTransition(() => {
        setOptimistic(next);
        navigate.replace(query === "" ? pathname : `${pathname}?${query}`);
      });
    },
    [navigate, pathname, searchParams, setOptimistic],
  );
  return [segment, setSegment];
}

/**
 * `/rankings` — "Top rated" (Social-Lists `pin-top`, D12, A133): Back and the
 * title with "n rated", Cellars-Shelves' type strip (count over word, All
 * first, a cell per kind rated), and the rows grouped under the owner's
 * stars ("5.0 ★ 21"), best first, in one inset card per group. A row is the
 * thumb well, the name, "Kind · Maker" and a chevron, and opens the item.
 * A hundred rows at a time, with "Show 100 more".
 *
 * The board draws the owner's own ratings, which is the default. Whose
 * scores (Me · Friends · Everyone) stays as one small segmented row under
 * the title: no board draws it, but removing it would drop the job
 * (FR-12, AMENDMENTS A149). The scope is an enum the server resolves: no
 * reviewer ids leave the browser (`fragments.ts`).
 */
export const RankingsClient = () => {
  const { types, setTypes } = useTypesFilterState();
  const [segment, setSegment] = useRankingSegment();
  const kind: ApiItemType | null =
    types !== undefined && types !== null && types.length === 1
      ? (types[0] ?? null)
      : null;

  const filters: Filters = { segment, types: (types ?? []).join(",") };

  const list = usePagedConnection({
    query: GetRankingsQuery,
    variables: (args: Filters, after) => ({
      scope: scopeOfSegment(args.segment),
      types:
        args.types === ""
          ? null
          : (args.types.split(",") as NonNullable<typeof types>),
      first: RANKINGS_PAGE_SIZE,
      after,
    }),
    select: (data) =>
      pageOf(unwrapResult(data?.rankings, "RankingsConnection"), (edge) =>
        rankingRowFromEntry(edge.node),
      ),
    // No server page: the page fetches its own first page.
    initial: null,
    initialArgs: filters,
  });

  // The URL is the filter's source of truth; follow it.
  const key = filtersKey(filters);
  const listKey = filtersKey(list.args);
  const { reset } = list;
  useEffect(() => {
    if (key !== listKey) {
      const [nextSegment, joined] = key.split("|");
      void reset({
        segment: segmentFromParam(nextSegment),
        types: joined ?? "",
      });
    }
  }, [key, listKey, reset]);

  const [{ data: friendData }] = useQuery({
    query: GetRankingFriendsQuery,
    pause: segment !== "friends",
  });
  const friends = unwrapResult(friendData?.myFriends, "FriendConnection");
  const hasFriends = friends.ok && friends.data.edges.length > 0;

  const [{ data: countData }] = useQuery({
    query: GetRankingCountsQuery,
    variables: { scope: scopeOfSegment(segment) },
  });
  const countOf = (field: keyof NonNullable<typeof countData>) => {
    const read = unwrapResult(countData?.[field], "RankingsConnection");
    return read.ok ? (read.data.totalCount ?? null) : null;
  };
  const allCount = countOf("all");

  const loading = list.status === "resetting" && list.rows.length === 0;
  const empty = !loading && list.failure === null && list.rows.length === 0;
  // LISTS-28: the count follows the chosen kind.
  const title = rankingCountLine(
    segment,
    kind === null ? allCount : countOf(COUNT_FIELD[kind]),
    kind !== null,
    RANKINGS_CAP,
  );

  return (
    <Page className="gap-4">
      <PinnedHeader title="Top rated" count={empty ? null : title} />
      <SegmentedControl
        aria-label="Whose scores"
        size="sm"
        value={segment}
        onValueChange={setSegment}
        options={RANKING_SEGMENTS}
      />
      {allCount !== null && allCount > 0 && (
        <CountFilters
          aria-label="Kinds"
          all={{ label: "All", count: allCount }}
          cells={kindCells((value) => countOf(COUNT_FIELD[value]))}
          value={kind}
          onValueChange={(next) => setTypes(next === null ? [] : [next])}
        />
      )}

      {list.failure !== null ? (
        <ErrorState
          title="Couldn’t load Top rated"
          action={
            <Button
              variant="outline"
              onClick={() => void reset(list.args, { fresh: true })}
            >
              Try again
            </Button>
          }
        />
      ) : loading ? (
        <div className="flex flex-col gap-2" aria-hidden>
          {[0, 1, 2, 3].map((k) => (
            <Skeleton key={k} className="h-14 w-full rounded-md" />
          ))}
        </div>
      ) : empty ? (
        <RankingsEmpty
          segment={segment}
          hasFriends={hasFriends}
          kind={kind}
          onAllKinds={() => setTypes([])}
        />
      ) : (
        <TopRatedGroups rows={list.rows} />
      )}

      {list.hasNextPage && list.rows.length > 0 && (
        <Button
          variant="outline"
          disabled={list.status === "loadingMore"}
          onClick={() => void list.loadMore()}
          className="self-center"
        >
          Show {RANKINGS_PAGE_SIZE} more
        </Button>
      )}
    </Page>
  );
};

/**
 * pin-top's rows: grouped by stars to the half, best first, each group under
 * its head ("5.0 ★ 21") in one inset card of "Kind · Maker" rows.
 */
export function TopRatedGroups({ rows }: { rows: readonly RankingGridRow[] }) {
  const groups = useMemo(
    () => groupByStars(rows, (row) => row.item.score),
    [rows],
  );
  return (
    <div data-slot="top-rated" className="flex flex-col gap-5">
      {groups.map((group) => (
        <PinnedList
          key={group.label}
          label={`${group.label} stars`}
          head={
            <h2
              data-slot="star-head"
              className="t-head m-0 flex items-center gap-1.5 px-0.5 text-ink"
            >
              <span className="tabular">{group.label}</span>
              <StarGlyph
                fraction={1}
                fillClass="text-gold"
                className="size-4"
              />
              <span className="sr-only">stars,</span>
              <span className="t-cap tabular text-ink-2">
                {group.rows.length}
              </span>
            </h2>
          }
          rows={group.rows.map((row) => itemPinnedRow(row))}
        />
      ))}
    </div>
  );
}

function RankingsEmpty({
  segment,
  hasFriends,
  kind,
  onAllKinds,
}: {
  segment: RankingSegment;
  hasFriends: boolean;
  kind: ApiItemType | null;
  onAllKinds: () => void;
}) {
  const copy = rankingsEmptyState(
    segment,
    hasFriends,
    kind === null ? null : kind.charAt(0) + kind.slice(1).toLowerCase(),
  );
  return (
    <PinnedEmpty
      glyph={
        segment === "friends" && !hasFriends && kind === null
          ? PersonAdd
          : Search
      }
      title={copy.title}
      action={
        copy.action === null ? undefined : copy.action === "all-kinds" ? (
          <Button variant="outline" onClick={onAllKinds}>
            Show all kinds
          </Button>
        ) : (
          <Button asChild variant="outline" className="text-act-ink">
            <Link href={copy.action.href} underline="none">
              {copy.action.label}
            </Link>
          </Button>
        )
      }
    />
  );
}
