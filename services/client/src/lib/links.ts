import {
  type ApiItemType,
  cellarItemHref,
} from "@/components/cellar-api/itemTypes";

/** Every bottle in every cellar of yours. */
export const ALL_BOTTLES_HREF = "/cellars/all";

/** The same list, open bottles only. */
export const ALL_OPEN_HREF = `${ALL_BOTTLES_HREF}?open=1`;

/**
 * T1: a bottle's page with the pour in view: Pour up for an open one, Open
 * one for a sealed one. The link itself writes nothing.
 */
export const drinkHref = (bottle: {
  readonly id: string;
  readonly cellarId: string;
  readonly type: ApiItemType;
}): string =>
  `${cellarItemHref(bottle.cellarId, bottle.type, bottle.id)}?act=pour`;
