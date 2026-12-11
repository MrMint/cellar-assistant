"use client";

import { GlassWater } from "lucide-react";
import { LabelPlate } from "@/components/app/LabelPlate";
import { Link } from "@/components/app/Link";
import { formatKitScore, Stars } from "@/components/app/parts/Stars";
import { ApiError } from "@/components/cellar-api/ApiError";
import { Timestamp } from "@/components/common/Timestamp";
import type { Page } from "@/lib/paging/paged-connection";
import { usePagedConnection } from "@/lib/paging/use-paged-connection";
import { logPageResult, type ProfileLogRow } from "./adapter";
import { ProfileSection, ShowMore } from "./FriendSections";
import { FriendLogPageQuery, PROFILE_LOG_PAGE_SIZE } from "./queries";

/** The kind's glyph plate in a raised well (no-photo thumb, under 75 px). */
function Thumb({ row }: { row: ProfileLogRow }) {
  return (
    <span
      aria-hidden
      className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-raised text-glyph"
    >
      {row.kind === "recipe" ? (
        <GlassWater className="size-5" />
      ) : row.itemType === null ? null : (
        <LabelPlate type={row.itemType} plate={{ name: row.title }} />
      )}
    </span>
  );
}

/** A log card: one entry, or `times` bare check-ins of one drink (F-53). */
export type LogGroup = { readonly row: ProfileLogRow; readonly times: number };

/** Nothing but the drink: no stars, no words, no flavours. */
const bare = (row: ProfileLogRow): boolean =>
  row.score === null && row.note === null && row.tags.length === 0;

/**
 * F-53 (WALK-B-9): the same drink checked in again and again that day reads
 * as one card, "Checked in 3 times", as Activity groups it, not as three
 * cards no one can tell apart. Only bare check-ins next to each other, of
 * the same drink, at the same place and with the same people, on the same
 * (UTC, so server and browser agree) day merge; a log with stars, a note or
 * flavours keeps its own card.
 */
export const groupLogRows = (rows: readonly ProfileLogRow[]): LogGroup[] => {
  const groups: { row: ProfileLogRow; times: number }[] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (
      last !== undefined &&
      bare(last.row) &&
      bare(row) &&
      last.row.kind === row.kind &&
      last.row.title === row.title &&
      last.row.href === row.href &&
      last.row.context === row.context &&
      last.row.createdAt.slice(0, 10) === row.createdAt.slice(0, 10)
    ) {
      last.times += 1;
      continue;
    }
    groups.push({ row, times: 1 });
  }
  return groups;
};

/** The card's verb (F-53), as Activity words it: "Checked in", "Made it". */
export const logVerb = ({ row, times }: LogGroup): string => {
  const verb = row.kind === "recipe" ? "Made it" : "Checked in";
  return times > 1 ? `${verb} ${times} times` : verb;
};

/** One log entry, as a card: what, their stars, their words, where, when. */
function LogCard({ group }: { group: LogGroup }) {
  const { row } = group;
  return (
    <li
      data-slot="friend-log-entry"
      className="relative flex items-start gap-3 rounded-lg border border-edge bg-surface-1 p-4"
    >
      <Thumb row={row} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        {row.href === null ? (
          <span className="t-head text-ink-2">{row.title}</span>
        ) : (
          <Link
            href={row.href}
            overlay
            underline="none"
            className="t-head text-ink"
          >
            {row.title}
          </Link>
        )}
        <span data-slot="friend-log-verb" className="t-cap text-ink-2">
          {logVerb(group)}
        </span>
        {row.score !== null && (
          <span className="flex items-center gap-2">
            <Stars value={row.score} tone="other" size="md" />
            <span className="t-cap tabular-nums text-ink-2">
              {formatKitScore(row.score)}
            </span>
          </span>
        )}
        {row.note !== null && (
          <p className="t-body line-clamp-3 text-ink">{row.note}</p>
        )}
        {row.tags.length > 0 && (
          <ul aria-label="Flavours" className="flex flex-wrap gap-1.5">
            {row.tags.map((tag) => (
              <li
                key={tag}
                className="t-cap rounded-sm bg-raised px-2 py-0.5 text-ink-2"
              >
                {tag}
              </li>
            ))}
          </ul>
        )}
        <p className="t-cap truncate text-ink-2">
          {row.context === "" ? null : <>{row.context} · </>}
          <Timestamp iso={row.createdAt} precision="date" />
        </p>
      </div>
    </li>
  );
}

/**
 * A friend's drink log (X18; Social-Friends 03 to 06): what they had, the
 * score they gave that glass (in ink, never gold: gold is the viewer's own),
 * their note and flavours, where and who with, newest first, each card into
 * the item. The first page is the server's; "Show more · 6 of 32" walks on,
 * and the end of a long log says so.
 */
export function FriendLog({
  userId,
  name,
  initialPage,
}: {
  userId: string;
  /** Their first name, for "End of Maya's log". */
  name: string;
  initialPage: Page<ProfileLogRow>;
}) {
  const log = usePagedConnection({
    query: FriendLogPageQuery,
    variables: (_args: string, after) => ({
      userId,
      first: PROFILE_LOG_PAGE_SIZE,
      after,
    }),
    select: (data) => logPageResult(data?.friendProfile),
    initial: initialPage,
    initialArgs: userId,
  });
  const ended =
    !log.canLoadMore &&
    log.failure === null &&
    log.rows.length > PROFILE_LOG_PAGE_SIZE;

  return (
    <ProfileSection
      label="Recent"
      section="logs"
      count={log.totalCount ?? log.rows.length}
      busy={log.status === "loadingMore"}
    >
      <ul aria-label="Recent logs" className="flex flex-col gap-2">
        {groupLogRows(log.rows).map((group) => (
          <LogCard key={group.row.id} group={group} />
        ))}
      </ul>
      {log.failure !== null && <ApiError error={log.failure} />}
      {log.canLoadMore && (
        <ShowMore
          shown={log.rows.length}
          total={log.totalCount}
          loading={log.status === "loadingMore"}
          onMore={() => void log.loadMore()}
        />
      )}
      {ended && (
        <p data-slot="log-end" className="t-cap py-2 text-center text-ink-2">
          End of {name}’s log
        </p>
      )}
    </ProfileSection>
  );
}
