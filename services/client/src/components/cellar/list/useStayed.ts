"use client";

import { useEffect, useState } from "react";
import { useClient } from "urql";
import { readEntries } from "./read-entries";

/** The address of "See them": All bottles, only what a batch's Undo left. */
export const STAYED_PARAM = "stayed";
export const stayedHref = (batchId: string): string =>
  `/cellars/all?status=all&${STAYED_PARAM}=${encodeURIComponent(batchId)}`;

export type Stayed = {
  /** The bottles that stayed; null while they are read, or with no batch. */
  ids: ReadonlySet<string> | null;
  failed: boolean;
};
const NONE: Stayed = { ids: null, failed: false };

/** The bottles an Undo left where they are, poured or moved since. */
export function useStayed(batchId: string | null): Stayed {
  const client = useClient();
  const [stayed, setStayed] = useState<Stayed & { of: string | null }>({
    ...NONE,
    of: null,
  });
  useEffect(() => {
    if (batchId === null) return;
    let live = true;
    void readEntries(client, batchId, ["STAYED"], () => live).then(
      (entries) => {
        if (!live) return;
        setStayed({
          of: batchId,
          failed: entries === null,
          ids:
            entries === null
              ? null
              : new Set(entries.flatMap((e) => e.cellarItemId ?? [])),
        });
      },
    );
    return () => {
      live = false;
    };
  }, [batchId, client]);
  return stayed.of === batchId ? stayed : NONE;
}
