import { TypeGlyph } from "@/components/app/TypeChip";
import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";

/** `Is this it?`'s one look-alike: its year bold, so it is read first. */
export function IsThisCard({
  name,
  type,
  year,
  photo,
  maker,
  held,
}: {
  name: string;
  type: ApiItemType;
  year?: string;
  photo?: string;
  maker?: string;
  /** `1 bottle in Home Cellar`. */
  held?: string | null;
}) {
  return (
    <div
      data-slot="is-this-candidate"
      className="flex items-center gap-3 rounded-lg bg-raised p-3"
    >
      <span
        aria-hidden
        className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-md bg-raised text-ink-2"
      >
        {photo === undefined ? (
          <TypeGlyph type={type} className="size-6" />
        ) : (
          // biome-ignore lint/performance/noImgElement: the catalogue photo's presigned URL.
          <img src={photo} alt="" className="size-full object-cover" />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="t-head line-clamp-2 text-ink">{name}</span>
        <span className="t-cap text-ink-2">
          {year !== undefined && (
            <b className="font-semibold text-ink">{year}</b>
          )}
          {year !== undefined && " · "}
          {itemTypeLabel(type)}
          {maker !== undefined && ` · ${maker}`}
        </span>
        {held != null && <span className="t-cap text-ink-2">{held}</span>}
      </span>
    </div>
  );
}
