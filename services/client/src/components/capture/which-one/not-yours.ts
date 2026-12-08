/**
 * The not-yours sheet's words and door (Capture-Camera `not-yours`, ADD-30):
 * a cellar the viewer may not add to offers the viewer's own instead of a
 * dead end. Plain functions (`not-yours.test.ts`).
 */
import type { ApiItemType } from "@/components/cellar-api/itemTypes";

export type NotYours = {
  title: string;
  body: string;
  /** The solid: `Add to <your cellar>`, absent when you keep none. */
  addText?: string;
  addHref?: string;
};

/**
 * `Maya's Wine Rack is Maya's` · `Only Maya adds bottles here.`, and `Add to
 * Home Cellar` into the viewer's own cellar (never the one shown: the camera
 * opens on `?cellar=<own>`, which the page checks against the cellars the
 * viewer may add to).
 */
/**
 * F-28 (FI1-6): the owner by first name, as the board does (`Maya's`), so
 * the title fits one line; a one-word name stays as it is.
 */
export const shortName = (name: string | null | undefined): string | null =>
  name?.trim().split(/\s+/)[0] || null;

export const notYours = ({
  cellarName,
  ownerName,
  own,
  type,
}: {
  cellarName: string;
  ownerName?: string | null;
  /** The viewer's own cellar to offer: the first one they may add to. */
  own?: { id: string; name: string } | null;
  /** The route's kind, carried to the camera when the route fixed one. */
  type?: ApiItemType;
}): NotYours => {
  const owner = shortName(ownerName);
  const words =
    owner === null
      ? {
          title: `${cellarName} isn't yours`,
          body: "Only its owners add bottles here.",
        }
      : {
          title: `${cellarName} is ${owner}’s`,
          body: `Only ${owner} adds bottles here.`,
        };
  if (own === undefined || own === null) return words;
  const query = new URLSearchParams({ cellar: own.id });
  if (type !== undefined) query.set("type", type);
  return {
    ...words,
    addText: `Add to ${own.name}`,
    addHref: `/add?${query.toString()}`,
  };
};
