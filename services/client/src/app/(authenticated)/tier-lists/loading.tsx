import { TierListsShell } from "@/components/app/RouteShells";
import { ListsIndexLoading } from "@/components/tier-list/lists/ListsIndexLoading";

/**
 * `/tier-lists`: "Lists" and its sections of cards on a phone; from `md`
 * the pins column and the card grid (Lists-desktop `index-loading`).
 */
export default function Loading() {
  return (
    <>
      <div className="md:hidden">
        <TierListsShell />
      </div>
      <ListsIndexLoading />
    </>
  );
}
