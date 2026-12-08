import { afterHistorySettles } from "@/components/app/overlays/layers";

/**
 * F-81 (W3-1): Create list closes the sheet and lands on the new list. The
 * sheet's close takes its history entry back off with an asynchronous Back;
 * a push made in the same tick lands first and that Back then undoes it,
 * leaving you on `/tier-lists`. So the push waits for the Back to land.
 */
export function landOnCreatedList(
  id: string,
  close: () => void,
  push: (href: string) => void,
): void {
  close();
  afterHistorySettles(() => push(`/tier-lists/${id}`));
}
