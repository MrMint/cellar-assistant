import { AI, ICON_STROKE } from "@/components/app/icons";
import { TypeGlyph } from "@/components/app/TypeChip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";

/**
 * The ask sheets' head (Capture-Camera `.dhead`, FI1-5, FI1-18): my photo
 * on the left, 72 px, and beside it the title, one line of what the read is
 * sure of, and where that came from (`Read from the label`, `Couldn't tell
 * from the label`). The sheet's own title stays the dialog's name (hidden);
 * this one is drawn for the eye only, so it is not read twice.
 */
export function AskHead({
  photo,
  title,
  sub,
  from,
  unread,
}: {
  photo?: string;
  title: string;
  /** What the read is sure of; nothing when it is sure of nothing. */
  sub?: string;
  from?: string;
  /** R-134: no label was photographed (an imported row): its kind and name. */
  unread?: { type?: ApiItemType | null; name?: string | null };
}) {
  return (
    <div data-slot="ask-head" className="flex items-start gap-3 pt-1">
      <span className="flex size-18 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-raised text-ink-2">
        {photo === undefined && unread?.type != null && (
          <TypeGlyph type={unread.type} className="size-6" />
        )}
        {photo !== undefined && (
          // biome-ignore lint/performance/noImgElement: the capture (a data URL) or its presigned file URL.
          <img src={photo} alt="As shot" className="size-full object-cover" />
        )}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-1.5">
        {/* F-189: a sheet's title is light (the board's `.sheet .t-title`,
            24/28 at the light weight), like every other sheet title. */}
        <p
          aria-hidden
          data-slot="ask-title"
          className="t-title font-light tracking-[-0.015em] text-ink"
        >
          {title}
        </p>
        {sub !== undefined && sub !== "" && (
          <p className="t-cap truncate text-ink-2">{sub}</p>
        )}
        {from !== undefined && (
          <p className="t-micro flex items-center gap-1 text-ink-2">
            <AI aria-hidden strokeWidth={ICON_STROKE} className="size-3.5" />
            {from}
          </p>
        )}
        {unread?.name != null && (
          <p className="t-cap line-clamp-2 text-ink-2">{unread.name}</p>
        )}
      </div>
    </div>
  );
}

/**
 * `Which one?`'s sub line: the kind and who made it (the board's `ak.meta`),
 * from the server's read or, before it answers, the strip's. Never "No name
 * read" while the strip names the read.
 */
export const whichOneSub = ({
  kind,
  maker,
  name,
}: {
  kind?: string;
  maker?: string | null;
  name?: string | null;
}): string =>
  [kind, maker || name]
    .filter((part): part is string => part !== undefined && part !== null)
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .join(" · ");
