"use client";

import { useCallback } from "react";
import { useClient } from "urql";
import type { TakenBack } from "@/components/capture/import/take-back";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { takeBackBatch } from "./add-batch";

/** Undo of an add by its batch, and the server's pages read again. */
export type UndoAdd = (batchId: string) => Promise<TakenBack | null>;

export function useUndoAdd(): UndoAdd {
  const client = useClient();
  const refresh = useBackgroundRefresh();
  return useCallback(
    async (batchId) => {
      const back = await takeBackBatch(client, batchId);
      refresh();
      return back;
    },
    [client, refresh],
  );
}
