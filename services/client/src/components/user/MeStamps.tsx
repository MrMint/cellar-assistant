"use client";

/**
 * Me's Stamps page (`/me/stamps`, HOM-35): the grid the hub used to carry,
 * now behind its "Stamps · 6 kinds tried" row, then the Palate passport and
 * its badges (LST-22, RA-18 (2): they left the place list's Insights for
 * Me). Stamps count distinct things only (styles, regions, kinds of drink,
 * recipes made); the rings are ink, never gold (WALK-30).
 *
 * Both reads are the browser's, after mount (plan L38): the page's frame is
 * on the server, and a failed read leaves its block out rather than erroring.
 */
import {
  BREADTH_STAMP_KINDS,
  BREADTH_STAMP_TIERS,
  type BreadthStampKind,
} from "@cellar-assistant/contracts/recap";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "urql";
import { ChevronRight } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { RecapStamp } from "@/components/recap/RecapStamp";
import {
  type BreadthStampData,
  BreadthStampsQuery,
  stampsFromResult,
} from "@/components/recap/recap-data";
import { computePalatePassport } from "@/components/tier-list/insights/computeInsightsStats";
import type { TierListInsightsItem } from "@/components/tier-list/types";
import { Button } from "@/components/ui/button";
import { stampNoun } from "@/lib/stamps/stamps";
import { MePassport } from "./MePassport";
import { MePassportQuery, passportItemsFromResult } from "./me-hub-data";

export function MeStamps() {
  // Mounted first: no query, no markup, on the server or in a static render.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted ? <MeStampsLoaded /> : null;
}

function MeStampsLoaded() {
  const [stampsRead] = useQuery({ query: BreadthStampsQuery });
  const [passportRead] = useQuery({ query: MePassportQuery });
  return (
    <MeStampsView
      stamps={stampsFromResult(stampsRead.data)}
      passport={passportItemsFromResult(passportRead.data)}
    />
  );
}

/** The kinds not stamped yet, in `BREADTH_STAMP_KINDS` order (F-52). */
export const lockedKinds = (
  stamps: readonly BreadthStampData[],
): BreadthStampKind[] =>
  BREADTH_STAMP_KINDS.filter(
    (kind) => !stamps.some((stamp) => stamp.kind === kind),
  );

/**
 * A stamp not earned yet (F-52): a dashed ring with the first tier, and
 * what earns it under it ("3 recipes made"), so "3 of 4" names the fourth.
 * Muted ink, never gold; the same size as an earned small stamp.
 */
function LockedStamp({ kind }: { kind: BreadthStampKind }) {
  const first = BREADTH_STAMP_TIERS[kind][0] ?? 1;
  const noun = stampNoun(kind, first);
  return (
    <span
      role="img"
      aria-label={`Not yet: ${first} ${noun}`}
      data-slot="me-stamp-locked"
      className="flex flex-1 flex-col items-center gap-2"
    >
      <span className="flex size-[60px] shrink-0 -rotate-[8deg] items-center justify-center rounded-full border-2 border-dashed border-ink-3 text-ink-2">
        <span className="t-head tabular leading-none">{first}</span>
      </span>
      <span className="t-cap line-clamp-2 w-full break-words text-center text-ink-2">
        {noun}
      </span>
    </span>
  );
}

/** The page body from what has been read; exported for the markup tests. */
export function MeStampsView({
  stamps,
  passport,
}: {
  stamps: readonly BreadthStampData[] | null;
  passport: readonly TierListInsightsItem[] | null;
}) {
  const passportStats = useMemo(
    () =>
      passport === null || passport.length === 0
        ? null
        : computePalatePassport([...passport]),
    [passport],
  );
  return (
    <div className="flex flex-col gap-6">
      {stamps !== null && (
        <section
          aria-labelledby="me-stamps-head"
          className="flex flex-col gap-2"
        >
          <h2
            id="me-stamps-head"
            className="t-head m-0 flex items-baseline gap-2 text-ink"
          >
            Your stamps
            <span
              data-slot="me-stamps-count"
              className="t-cap tabular text-ink-2"
            >
              {`${stamps.length} of ${BREADTH_STAMP_KINDS.length}`}
            </span>
          </h2>
          <div className="overflow-hidden rounded-md border border-edge bg-card">
            <ul
              data-slot="me-stamps"
              aria-label="Your stamps"
              className="m-0 grid list-none grid-cols-4 gap-2 px-3.5 py-4"
            >
              {stamps.map((stamp) => (
                <li
                  key={stamp.kind}
                  className="flex w-full min-w-0 justify-center"
                >
                  <RecapStamp stamp={stamp} size="sm" />
                </li>
              ))}
              {lockedKinds(stamps).map((kind) => (
                <li key={kind} className="flex w-full min-w-0 justify-center">
                  <LockedStamp kind={kind} />
                </li>
              ))}
            </ul>
          </div>
          {stamps.length === 0 && (
            <>
              <p className="t-cap m-0 text-ink-2">
                Stamps count new styles, regions, kinds of drink and recipes.
                Check in what you drink and make to earn them.
              </p>
              <Button
                asChild
                variant="outline"
                className="self-start text-act-ink"
              >
                <Link href="/search" underline="none">
                  Find a drink to check in
                  <ChevronRight aria-hidden className="size-4" />
                </Link>
              </Button>
            </>
          )}
        </section>
      )}
      {passportStats !== null && (
        <section aria-labelledby="me-passport-head" data-slot="me-passport">
          <MePassport stats={passportStats} />
        </section>
      )}
    </div>
  );
}
