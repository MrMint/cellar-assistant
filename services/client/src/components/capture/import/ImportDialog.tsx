"use client";

import { useWhereCellars } from "../where";
import { ImportScreen } from "./ImportScreen";
import type { ImportMode } from "./mode";

/** What imports' screen opens with, as a dialog over a page (F-205). */
export type ImportStart = {
  readonly mode: ImportMode;
  readonly cellar?: string;
  readonly name?: string;
};

/**
 * F-205 (V2-fid-31): from `md` up, Type it and Import a spreadsheet are a
 * dialog over the page Add was open over (the board draws the shelf behind
 * it), held by the shell as Add is, rather than the `/add/import` route,
 * which has no page behind. The cellars are the ones Add reads; until they
 * answer, nothing is drawn. Phones keep the route.
 */
export function ImportDialog({
  start,
  onLeave,
}: {
  start: ImportStart;
  /** `toAdd`: Back to Add, so Add opens again over the same page. */
  onLeave: (toAdd: boolean) => void;
}) {
  const cellars = useWhereCellars();
  if (cellars === null) return null;
  return (
    <ImportScreen
      mode={start.mode}
      cellars={cellars}
      carriedCellarId={start.cellar}
      {...(start.name === undefined ? {} : { carriedName: start.name })}
      onLeave={onLeave}
    />
  );
}
