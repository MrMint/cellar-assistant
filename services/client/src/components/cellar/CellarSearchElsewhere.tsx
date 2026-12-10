import { ChevronRight, Star } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { ListRow } from "@/components/app/Page";
import { formatScore } from "@/components/app/Score";
import { ratingSummary } from "@/components/common/rating/rating";
import { unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { cellarBottleHref, cellarGroupCell } from "./adapter";
import { BottleThumb } from "./BottleThumb";
import { elsewhereGroups, elsewhereMeta } from "./CellarSearchSummary";
import { CellarSearchElsewhereQuery } from "./fragments";

/**
 * An elsewhere row's meta line (H5-78, Cellars-Shelves `elsewhere`): your
 * rating ("4.5 ★") then the subtitle and ×N, set apart by the line's gap as
 * the board's `.rl` draws it, never by a " · " that would start the line
 * when the rating is read as an image.
 */
export function ElsewhereMeta({
  mine,
  meta,
}: {
  mine: number | null | undefined;
  meta: string;
}) {
  return (
    <span
      data-slot="elsewhere-meta"
      className="flex min-w-0 items-center gap-2"
    >
      {mine !== null && mine !== undefined && (
        <span
          role="img"
          aria-label={`Your rating: ${ratingSummary(mine)}`}
          className="tabular inline-flex shrink-0 items-center gap-0.5"
        >
          {formatScore(mine)}
          <Star
            aria-hidden
            className="size-[0.9em] fill-current text-gold"
            strokeWidth={0}
          />
        </span>
      )}
      {meta !== "" && <span className="truncate">{meta}</span>}
    </span>
  );
}

/** How many hits the fan-out shows. */
export const ELSEWHERE_SHOWN = 6;

/**
 * "Pliny is in Lake House Fridge" (X04's cross-cellar fan-out): while you
 * search one cellar, the same phrase asked of your other cellars. One group
 * per cellar, headed "In <cellar>" with its count (CEL-40; the board's
 * list-view group head, 20 px light), each hit the
 * board's item row: thumb, name, your rating leading the meta, chevron.
 * Streams in under its own Suspense after the results, and is silent when
 * there is nothing elsewhere — or when asking failed, since it is a hint and
 * not the answer.
 */
export async function CellarSearchElsewhere({
  cellarId,
  search,
}: {
  cellarId: string;
  search: string;
}) {
  const phrase = search.trim();
  if (phrase === "") return null;
  const data = await apiServerQuery(CellarSearchElsewhereQuery, {
    search: phrase,
    excludeCellarId: cellarId,
    first: ELSEWHERE_SHOWN,
  });
  const result = unwrapResult(
    data.cellarSearchElsewhere,
    "CellarSearchElsewhereConnection",
  );
  if (!result.ok || result.data.edges.length === 0) return null;

  const groups = elsewhereGroups(
    result.data.edges.map((edge) => {
      const cell = cellarGroupCell(edge.node.group);
      return {
        cellar: edge.node.cellar,
        cell,
        count: cell.group?.count ?? 1,
      };
    }),
  );

  return (
    <div data-slot="cellar-search-elsewhere" className="flex flex-col gap-6">
      {groups.map((group) => (
        <section
          key={group.cellarId}
          aria-labelledby={`elsewhere-${group.cellarId}`}
          data-slot="cellar-search-elsewhere-group"
          className="flex flex-col gap-2"
        >
          <div className="flex min-h-11 items-center gap-2">
            <h2
              id={`elsewhere-${group.cellarId}`}
              className="t-quote m-0 truncate font-light text-ink"
            >
              {group.title}
            </h2>
            <span className="t-cap tabular text-ink-3">{group.count}</span>
          </div>
          {/* FI2-23 (H5-160): the board's `.rows`, a filled card with
              hairlines and no outline, as the Finished diary draws it. */}
          <div className="flex flex-col divide-y divide-rule overflow-hidden rounded-lg bg-card">
            {group.hits.map(({ cellar, cell, count }) => {
              const mine = cell.item.myScore;
              const meta = elsewhereMeta({
                subtitle: cell.item.subtitle,
                count,
              });
              return (
                <ListRow
                  key={`${cellar.id}/${cell.item.id}`}
                  leading={<BottleThumb cell={cell} className="w-10" />}
                  title={
                    <Link
                      overlay
                      underline="none"
                      href={cellarBottleHref(cellar.id, cell)}
                      className="line-clamp-2 whitespace-normal"
                    >
                      {cell.item.name}
                    </Link>
                  }
                  description={<ElsewhereMeta mine={mine} meta={meta} />}
                  trailing={<ChevronRight aria-hidden className="size-5" />}
                />
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
