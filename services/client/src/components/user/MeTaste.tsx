"use client";

import { Award as StampGlyph, ChartPie as TasteGlyph } from "lucide-react";
/**
 * Me's "Your taste" block (Shell-Home Me, RA-18 (2)): Taste profile with how
 * many ratings it is drawn from, Your recap naming the last complete month
 * (HOM-36; another when nothing happened in it, PEOPLE-23), and Stamps with
 * how many kinds of drink you have tried.
 *
 * The three rows are fixed and render on the server; their second lines are
 * the browser's. The month is read from the app's clock after mount (H-43:
 * the fixture day in a board shoot, the viewer's own calendar otherwise),
 * and the counts from `MeTasteQuery`, which the hub never waits on.
 */
import type { RecapPeriod } from "@cellar-assistant/contracts/recap";
import { useEffect, useState } from "react";
import { useQuery } from "urql";
import { CalendarDays } from "@/components/app/icons";
import {
  recapPeriodKey,
  recapPeriodShort,
  recapRowMonth,
  viewerTimeZone,
} from "@/components/recap/recap-copy";
import { MeLinkRow, MeSection } from "./MeRow";
import {
  kindsLine,
  MeTasteQuery,
  meTasteFromResult,
  ratingsLine,
} from "./me-hub-data";

export const RECAP_ROW_LABEL = "Your recap";

/** The recap row before the months are read: plain, and opening the deck. */
const recapLink = (month: RecapPeriod | null) =>
  month === null
    ? { href: "/recap", description: undefined }
    : {
        href: `/recap?period=${recapPeriodKey(month)}`,
        description: recapPeriodShort(month),
      };

export function MeTaste() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return <MeTasteView mounted={mounted} />;
}

function MeTasteView({ mounted }: { mounted: boolean }) {
  const [result] = useQuery({
    query: MeTasteQuery,
    variables: { timeZone: viewerTimeZone() },
    pause: !mounted,
  });
  const taste = meTasteFromResult(result.data);
  return (
    <MeTasteRows
      ratings={taste.ratings}
      kinds={taste.kinds}
      month={
        taste.recapMonths === null ? null : recapRowMonth(taste.recapMonths)
      }
    />
  );
}

/** The rows from what is known; exported for the markup tests. */
export function MeTasteRows({
  ratings,
  kinds,
  month,
}: {
  ratings: number | null;
  kinds: number | null;
  month: RecapPeriod | null;
}) {
  const recap = recapLink(month);
  return (
    <MeSection id="taste" label="Your taste">
      <MeLinkRow
        label="Taste profile"
        href="/taste-profile"
        icon={TasteGlyph}
        description={ratingsLine(ratings)}
      />
      <MeLinkRow
        label={RECAP_ROW_LABEL}
        href={recap.href}
        icon={CalendarDays}
        description={recap.description}
      />
      <MeLinkRow
        label="Stamps"
        href="/me/stamps"
        icon={StampGlyph}
        description={kindsLine(kinds)}
      />
    </MeSection>
  );
}
