"use client";

import { createContext, useContext } from "react";

/**
 * H5-5 / ADD-78: the back-label camera, opened straight from a link. To
 * finish's `Back label` sends `/add?draft=<id>&type=<T>&back=1`: the draft
 * reopens on its form with the back-label camera already open, so the
 * shutter is one tap away (Add-bottle's `attach: 'back'`).
 *
 * `/add` reads the param (`wantsBackLabel`), and `CaptureSurface` hands it to
 * the bottle flow through `BackLabelIntent`, so the flow needs no new prop:
 * it calls `useOpenBackLabel()` once its resumed draft's form shows.
 */
export const BACK_LABEL_PARAM = "back";

/** Only `back=1` opens it; anything else is no ask. */
export const wantsBackLabel = (value: string | string[] | undefined): boolean =>
  (Array.isArray(value) ? value[0] : value) === "1";

/** The link that reopens a draft with its back-label camera open. */
export const backLabelHref = ({
  draftId,
  itemType,
}: {
  draftId: string;
  itemType: string;
}): string => {
  const query = new URLSearchParams({
    draft: draftId,
    type: itemType,
    [BACK_LABEL_PARAM]: "1",
  });
  return `/add?${query.toString()}`;
};

/**
 * True on the first bottle run of an `/add` opened with `back=1` and a draft
 * to resume: the flow opens its back-label camera once the form shows.
 */
export const BackLabelIntent = createContext(false);

export const useOpenBackLabel = (): boolean => useContext(BackLabelIntent);
