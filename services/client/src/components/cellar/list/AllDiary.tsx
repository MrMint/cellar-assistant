"use client";

import { useState } from "react";
import { ShowMore } from "@/components/app/ShowMore";
import { diaryMonths } from "../diary";
import { DiaryRow } from "../FinishedDiary";
import type { AllDiaryEntry } from "./all-diary";

/** Rows drawn before Show more; the whole list is already here. */
const ROWS = 60;

/**
 * All bottles' Finished, as a cellar's own diary is drawn (`FinishedDiary`):
 * by the month you finished them, latest first.
 */
export function AllDiary({
  entries,
  timeZone,
}: {
  entries: readonly AllDiaryEntry[];
  timeZone: string;
}) {
  const [shown, setShown] = useState(ROWS);
  return (
    <div data-slot="finished-diary" className="flex flex-col gap-5">
      {diaryMonths(entries.slice(0, shown), timeZone).map((month) => (
        <section
          key={month.key}
          data-slot="diary-month"
          className="flex flex-col gap-2"
        >
          <h2 className="t-cap m-0 px-1 text-ink-2">{month.label}</h2>
          <div className="flex flex-col divide-y divide-rule overflow-hidden rounded-lg bg-card">
            {month.entries.map((entry) => (
              <DiaryRow
                key={entry.id}
                cellarId={entry.cellar.id}
                entry={entry}
                timeZone={timeZone}
              />
            ))}
          </div>
        </section>
      ))}
      {shown < entries.length && (
        <ShowMore pending={false} onClick={() => setShown(shown + ROWS)} />
      )}
    </div>
  );
}
