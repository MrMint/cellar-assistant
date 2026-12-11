import { ListPageShell } from "@/components/app/RouteShells";
import { ToFinishPaneSkeleton } from "@/components/drafts/ToFinishPaneSkeleton";

/**
 * `/to-finish`: the count line and the To finish rows; from `md` up the 440
 * pane's skeleton beside them (Add-desktop `to-finish-loading`).
 */
export default function Loading() {
  return (
    <div data-slot="to-finish-loading" className="md:flex md:items-start">
      <div className="min-w-0 flex-1 md:ml-4 md:max-w-[720px]">
        <ListPageShell label="drafts" title="To finish" caption />
      </div>
      <ToFinishPaneSkeleton className="sticky top-0 -my-4 -mr-4 ml-auto hidden h-[calc(100dvh-4.75rem)] md:flex" />
    </div>
  );
}
