"use client";

import { useCallback } from "react";
import { useMutation } from "urql";
import { notify } from "@/components/app/notify";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import type { ApiItemType } from "@/components/item-api/itemTypes";
import { unwrapResult } from "@/lib/api/result";
import { targetInput, wantToTryMessage } from "./adapter";
import { announceWantToTry } from "./changes";
import { SetWantToTryMutation } from "./queries";

/**
 * H-47: put a drink just saved with no cellar on Want to try. Unlike
 * `useWantToTry` it holds no state: Add has moved on to the next bottle, or
 * closed, by the time the server answers.
 */
export function useWantAdded(): (item: {
  itemType: ApiItemType;
  itemId: string;
  name?: string;
}) => Promise<void> {
  const [, setWantToTry] = useMutation(SetWantToTryMutation);
  const refresh = useBackgroundRefresh();
  return useCallback(
    async ({ itemType, itemId, name }) => {
      const target = { kind: "ITEM", itemType, itemId } as const;
      const result = await setWantToTry({
        target: targetInput(target),
        wantToTry: true,
      });
      const saved = unwrapResult(
        result.data?.setWantToTry,
        "SetWantToTryPayload",
      );
      if (!saved.ok || !saved.data.wantToTry) {
        // The drink itself is in the catalog: its page has the bookmark.
        notify(
          `${name ?? "It"} was added, but isn’t on Want to try. Search for it and save it from its page.`,
          { tone: "error" },
        );
        return;
      }
      announceWantToTry(target, true);
      refresh();
      notify(wantToTryMessage(true, name));
    },
    [setWantToTry, refresh],
  );
}
