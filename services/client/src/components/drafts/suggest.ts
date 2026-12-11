/**
 * F-37 (DSA-48, Add-desktop "Suggest details runs the AI suggestion"): what
 * To finish's pane offers after `suggestNewItemDetails`, asked about the
 * draft's own onboarding id (#985). One proposal per field the answer has a
 * value for that the draft does not hold yet, **none of them applied**: the
 * person taps a chip to use one, and Add is the only write (X19, as the edit
 * form and the menu-line draft).
 *
 * The name stays the person's and the label's, and the vintage is their
 * answer, so neither is ever offered.
 */
import {
  ATTRIBUTE_INPUT_KEY,
  ITEM_FORM_RULES,
  staticOptionValues,
} from "@/components/item-api/itemFormRules";
import {
  type CorrectionProposal,
  correctionProposals,
  defaultsObject,
} from "@/lib/items/correction";
import type { Draft, DraftFields } from "./needs";

/** The paths a suggestion may fill in the pane. */
const OFFERED = /^(country|brandName|attributes\.(?!vintage$).+)$/;

const text = (value: unknown): string =>
  typeof value === "string"
    ? value
    : typeof value === "number" || typeof value === "boolean"
      ? String(value)
      : "";

/** The draft's own fields, as `suggestNewItemDetails` takes them for context. */
export const suggestInput = (fields: DraftFields, name: string) => {
  const attributes: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields.attributes ?? {})) {
    const held = text(value);
    if (held !== "") attributes[key] = held;
  }
  return {
    name,
    country: fields.country ?? null,
    brandName: fields.brandName ?? null,
    attributes,
  };
};

/** The chips for a suggestion answer's `defaults`, against the draft. */
export const draftSuggestions = (
  draft: Pick<Draft, "itemType">,
  fields: DraftFields,
  defaults: unknown,
): readonly CorrectionProposal[] => {
  const type = draft.itemType;
  const rules = ITEM_FORM_RULES[type].attributes.map((field) =>
    field.kind === "date" ? { ...field, kind: "year" as const } : field,
  );
  const current = suggestInput(fields, fields.name ?? "");
  const { proposals } = correctionProposals({
    defaults: defaultsObject(defaults),
    bagKey: ATTRIBUTE_INPUT_KEY[type],
    fields: rules,
    current: {
      name: current.name,
      description: fields.description ?? "",
      country: current.country ?? "",
      brandName: current.brandName ?? "",
      attributes: current.attributes,
    },
    source: "suggested",
    allowedValues: (field) =>
      field.kind === "static" ? staticOptionValues(field.options) : null,
  });
  return proposals.filter((proposal) => OFFERED.test(proposal.path));
};
