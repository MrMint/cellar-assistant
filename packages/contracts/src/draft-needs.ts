/**
 * What an unfinished draft still needs before it can go in (qa2 PR 2, D2).
 *
 * Its own subpath: the client's draft form and the server's Ready count read
 * the same function, and the package root would pull `node:crypto` into the
 * browser.
 */
import type { BatchCellarDto } from "./batches.ts";
import { isKindUnknown, isWhichOne, toFinishReasonOf } from "./drafts.ts";
import type { ItemType } from "./items.ts";
import type { ItemOnboardingDto, VintageAnswer } from "./onboarding.ts";

/**
 * One per draft, the first that applies in this order, so the counts add up
 * to the drafts. The ones answered draft by draft come before the ones a chip
 * can set on many at once.
 */
export const DRAFT_NEEDS = [
  /** The label read failed; take the photo again (LB15). */
  "PHOTO",
  "SEVERAL_MATCHES",
  "NO_NAME",
  /** A name read off a photo that nobody has confirmed (LB10). */
  "CHECK_NAME",
  /** No kind, or no style where the kind must have one. */
  "NO_KIND",
  "NO_YEAR",
  "NO_CELLAR",
] as const;
export type DraftNeed = (typeof DRAFT_NEEDS)[number];

/** What a kind must have before a draft of it can go in, besides a name. */
export type DraftKindSpec = {
  /** The attribute that holds the kind's style. */
  readonly styleKey: string;
  /** The server refuses this kind without its style (wine, spirit). */
  readonly styleRequired: boolean;
  /** A wine: the year must be answered, "no vintage" included. */
  readonly vintage: boolean;
};

export const DRAFT_KINDS: Readonly<Record<ItemType, DraftKindSpec>> = {
  BEER: { styleKey: "style", styleRequired: false, vintage: false },
  WINE: { styleKey: "style", styleRequired: true, vintage: true },
  SPIRIT: { styleKey: "spiritType", styleRequired: true, vintage: false },
  COFFEE: { styleKey: "roastLevel", styleRequired: false, vintage: false },
  SAKE: { styleKey: "sakeType", styleRequired: false, vintage: false },
  TEA: { styleKey: "category", styleRequired: false, vintage: false },
};

/** A draft's fields: `ConfirmItemOnboardingInput`'s item fields. */
export type DraftFields = {
  name?: string;
  description?: string;
  country?: string;
  brandName?: string;
  attributes?: Record<string, unknown>;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

/** `draftFields` (an object) as fields, keeping only what the shape allows. */
export const fieldsOf = (value: unknown): DraftFields => {
  if (!isRecord(value)) return {};
  const out: DraftFields = {};
  const name = text(value.name);
  if (name !== undefined) out.name = name;
  const description = text(value.description);
  if (description !== undefined) out.description = description;
  const country = text(value.country);
  if (country !== undefined) out.country = country;
  const brandName = text(value.brandName);
  if (brandName !== undefined) out.brandName = brandName;
  if (isRecord(value.attributes)) out.attributes = { ...value.attributes };
  return out;
};

/**
 * What of a draft's own fields blocks it from landing: the server's floor. A
 * wine's or spirit's style is NOT NULL, and a wine's vintage must be answered
 * (X19).
 */
export type Need = "name" | "style" | "vintage";

const present = (value: unknown): boolean =>
  value !== undefined && value !== null && value !== "";

/** What blocks these fields from landing, in the order the sheet asks it. */
export const needsOf = (
  type: ItemType,
  fields: DraftFields,
  vintageAnswer: VintageAnswer,
): Need[] => {
  const spec = DRAFT_KINDS[type];
  const bag = fields.attributes ?? {};
  const out: Need[] = [];
  if (!present(fields.name)) out.push("name");
  if (spec.styleRequired && !present(bag[spec.styleKey])) out.push("style");
  if (
    spec.vintage &&
    (vintageAnswer === "UNANSWERED" ||
      (vintageAnswer === "VINTAGE" && !present(bag.vintage)))
  ) {
    out.push("vintage");
  }
  return out;
};

/** The DTO carries `draftFields` as a JSON string. */
const storedFieldsOf = (draftFields: string | null): DraftFields => {
  if (draftFields === null) return {};
  try {
    return fieldsOf(JSON.parse(draftFields));
  } catch {
    return {};
  }
};

/**
 * Somebody stood behind the name (D4, LB10): they imported it, typed it with
 * no photo to read it off, or confirmed it.
 */
const isNameVouchedFor = (draft: ItemOnboardingDto): boolean =>
  draft.source === "import" ||
  (draft.frontLabelImageId === null &&
    draft.backLabelImageId === null &&
    draft.imageId === null) ||
  draft.confirmedFields.includes("name");

/**
 * Its first need, or `null` when it is ready. A draft that is filed or deleted
 * needs nothing either, so a caller about to file one checks its status too.
 */
export const draftNeedOf = (draft: ItemOnboardingDto): DraftNeed | null => {
  if (draft.status === "FAILED") return "PHOTO";
  if (
    draft.status === "CONFIRMED" ||
    draft.status === "MATCHED" ||
    draft.status === "DISCARDED"
  ) {
    return null;
  }
  if (isWhichOne(draft)) return "SEVERAL_MATCHES";
  const needs = needsOf(
    draft.itemType,
    storedFieldsOf(draft.draftFields),
    draft.vintageAnswer,
  );
  if (needs.includes("name")) {
    // A read nobody has saved yet is shown by the name it read (R-111).
    return draft.draftFields === null && present(draft.displayName)
      ? "CHECK_NAME"
      : "NO_NAME";
  }
  if (!isNameVouchedFor(draft)) return "CHECK_NAME";
  if (
    needs.includes("style") ||
    isKindUnknown(draft.defaults) ||
    toFinishReasonOf(draft, false) === "UNKNOWN_KIND"
  ) {
    return "NO_KIND";
  }
  if (needs.includes("vintage")) return "NO_YEAR";
  return draft.cellarId === null && !draft.noCellar ? "NO_CELLAR" : null;
};

/** `DraftsCollectionActor.toFinishSummary`: To finish's head and its button. */
export type ToFinishSummaryDto = {
  /** Drafts listed, ready ones too; menu matches are not drafts. */
  readonly total: number;
  readonly readyDrinks: number;
  readonly readyBottles: number;
  /** Ready drafts whose drink the catalog lacks. */
  readonly newDrinks: number;
  /** Where the ready bottles would go, most first. */
  readonly cellars: readonly BatchCellarDto[];
  /** In {@link DRAFT_NEEDS}' order; a need with no drafts is left out. */
  readonly needs: readonly {
    readonly need: DraftNeed;
    readonly count: number;
  }[];
};
