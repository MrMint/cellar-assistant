import { TypeGlyph } from "@/components/app/TypeChip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";

/**
 * Capture-Quantity `known`: the one drink it is, how many are there, and its
 * two other answers beside it. The count row and the button that adds are the
 * sheet's foot.
 */
export function KnownDrink({
  title,
  name,
  itemType,
  meta,
  photo,
  here = 0,
  busy = false,
  onCheckIn,
  onNotThis,
}: {
  /** Drawn here when the sheet hides its own. */
  title?: string;
  name: string;
  itemType: ApiItemType;
  meta: string;
  photo?: string;
  /** Bottles of it in that cellar, when that is known. */
  here?: number;
  busy?: boolean;
  onCheckIn?: () => void;
  onNotThis: () => void;
}) {
  return (
    <div data-slot="known-drink" className="flex flex-col gap-3 pb-2">
      {title !== undefined && <p className="t-title text-ink">{title}</p>}
      <div className="flex items-start gap-3">
        <span className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-md bg-raised text-ink-2">
          {photo === undefined ? (
            <TypeGlyph type={itemType} className="size-8" />
          ) : (
            // biome-ignore lint/performance/noImgElement: the capture (a data URL) or its presigned file URL.
            <img src={photo} alt="" className="size-full object-cover" />
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="line-clamp-2 text-[16.5px] leading-[22px] text-ink">
            {name}
          </span>
          {meta !== "" && (
            <span className="t-cap tabular line-clamp-2 text-ink-2">
              {meta}
            </span>
          )}
          {here > 0 && (
            <span className="t-cap tabular text-ink-2">{here} there now</span>
          )}
          <span className="mt-2 flex flex-wrap gap-2">
            {onCheckIn !== undefined && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={onCheckIn}
                className="h-11 px-2.5"
              >
                Check in
              </Button>
            )}
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                feedback("press");
                onNotThis();
              }}
              className="h-11 px-2.5"
            >
              Not this
            </Button>
          </span>
        </span>
      </div>
    </div>
  );
}
