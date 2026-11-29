/**
 * How a stored `item_image.placeholder` says it is a ThumbHash: `th:` +
 * base64. Its own module, with no image library behind it, so the actors that
 * only *check* the format (`ItemActor`, `MaintenanceActor`) import nothing
 * that decodes images; `./image-placeholder.ts` is the encoder.
 */

/** The prefix every ThumbHash placeholder starts with. */
export const THUMBHASH_PREFIX = "th:";

/** True for a ThumbHash placeholder (rather than a legacy data URL). */
export const isThumbHashPlaceholder = (
  value: string | null | undefined,
): boolean => value?.startsWith(THUMBHASH_PREFIX) === true;
