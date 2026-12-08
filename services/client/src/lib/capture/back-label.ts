/**
 * H5-5 / ADD-78: the back-label camera, opened straight from a link. To
 * finish's `Back label` sends `/add?draft=<id>&type=<T>&back=1`: the draft
 * reopens on its form with the back-label camera already open, so the
 * shutter is one tap away (Add-bottle's `attach: 'back'`).
 *
 * `/add` reads the param (`wantsBackLabel`), and `CaptureSurface` hands it to
 * the bottle flow through `BackLabelIntent` (`back-label-intent.ts`), so the flow needs no new prop:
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
 * Whether the bottle flow opens its back-label camera now: asked for, not
 * yet opened this run, on the reopened draft's form, with a front label
 * sent and no back label yet.
 */
export const opensBackLabel = ({
  asked,
  opened,
  atForm,
  labelSent,
  hasBackLabel,
}: {
  asked: boolean;
  opened: boolean;
  atForm: boolean;
  labelSent: boolean;
  hasBackLabel: boolean;
}): boolean => asked && !opened && atForm && labelSent && !hasBackLabel;
