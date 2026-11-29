/**
 * `82450ad1:src/utilities/hooks.ts`, restored for the domain waves.
 *
 * Unchanged except: `ItemTypeValue`/`ITEM_TYPES` come from the SDL's
 * `ItemType`; `?types=` is parsed by `parseTypesParam` instead of a bare
 * `JSON.parse` that crashed the page on a hand-edited URL (§7). The old
 * `?reviewers=` hook went with the rankings toggles it served: `/rankings`
 * keeps its own `?scope=` (N15, `components/ranking/RankingsClient.tsx`).
 * The per-page scroll hooks went too: the shell restores every list's scroll
 * on Back (`components/app/scroll-restore.ts`).
 */

import { useSearchParams } from "next/navigation";
import { isEmpty } from "ramda";
import { startTransition, useEffect, useOptimistic, useRef } from "react";
import { useNavigate } from "@/components/app/useNavigate";
import {
  ITEM_TYPES,
  type ApiItemType as ItemTypeValue,
} from "@/components/cellar-api/itemTypes";
import { parseTypesParam } from "./types-param";

export function useInterval(callback: () => void, delay: number) {
  const intervalRef = useRef<number | null>(null);
  const savedCallback = useRef(callback);
  useEffect(() => {
    savedCallback.current = callback;
  }, [callback]);
  useEffect(() => {
    const tick = () => savedCallback.current();
    intervalRef.current = window.setInterval(tick, delay);
    return () => {
      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
      }
    };
  }, [delay]);
  return intervalRef;
}

export const useTypesFilterState = () => {
  const navigate = useNavigate();
  const searchParams = new URLSearchParams(useSearchParams());

  const parsedTypes = parseTypesParam(searchParams.get("types"));
  const [optimisticTypes, setOptimisticTypes] =
    useOptimistic<ItemTypeValue[]>(parsedTypes);

  const setTypes = (t: ItemTypeValue[]) => {
    if (isEmpty(t) || t.length >= ITEM_TYPES.length) {
      startTransition(() => setOptimisticTypes([]));
      searchParams.delete("types");
    } else {
      startTransition(() => setOptimisticTypes(t));
      searchParams.set("types", JSON.stringify(t));
    }
    navigate.replace(`?${searchParams}`);
  };

  return { types: optimisticTypes, setTypes };
};
