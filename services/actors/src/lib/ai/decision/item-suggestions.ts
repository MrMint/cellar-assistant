/**
 * The decision-backed `item_suggestions` seam, asking `suggestion_decision`
 * (decisions build, part D.1; L26).
 *
 * "Suggest details" from the name and brand alone: one `choice` per wanted
 * closed-vocabulary field over its allowed values plus `NOT_DETERMINABLE`, in
 * one text-only call. Measured on the 49 legible fixture labels: 81% of fields
 * right and 2% wrong at every choice, against 64% and 5% for Flash-Lite
 * (`src/eval/models/README.md`).
 *
 * - A value is filled at p ≥ 0.5, with its L7 field confidence in
 *   `defaults[FIELD_CONFIDENCE_KEY]`.
 * - Wanted free fields (`region`) and any field over 254 values go to the
 *   generative suggestion call for those fields alone, in parallel; with no
 *   generative provider they stay blank (L26).
 * - `abstained` is "no field filled"; `note` is `null` (no client reads the
 *   product note). The seam's result type is unchanged.
 * - A failed call fails the request (L5); nothing here swallows an error (L42).
 */
import {
  FIELD_CONFIDENCE_KEY,
  type FieldConfidence,
  ITEM_ATTRIBUTE_KEY,
} from "@cellar-assistant/contracts";
import {
  type ItemSuggestionsProvider,
  keepWanted,
  requireSuggestibleInput,
  type SuggestibleField,
} from "../../item-suggestions.ts";
import type {
  DecisionBuilder,
  DecisionQuestion,
  DecisionResponse,
  MeteredDecider,
} from "../decider-types.ts";
import { DECISION_MODEL } from "../gemini-decisions.ts";
import { providerItemSuggestions } from "../seams.ts";
import {
  CONSTRAINED_ITEM_ATTRIBUTES,
  type ConstrainedAttribute,
  type ItemVocabulary,
  itemVocabulary,
} from "../vocabulary.ts";
import {
  closedFieldQuestion,
  closedFieldValue,
  fitsOneQuestion,
  humanField,
  NOT_DETERMINABLE,
  questionKeyOf,
} from "./item-defaults.ts";

export type DecisionItemSuggestionsDeps = {
  readonly suggestion: MeteredDecider;
  /** The generative pass, for free fields and oversized vocabularies; or none. */
  readonly generative: ItemSuggestionsProvider | null;
  readonly vocabulary?: () => Promise<ItemVocabulary>;
};

const asRecord = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export const decisionItemSuggestions =
  (deps: DecisionItemSuggestionsDeps): ItemSuggestionsProvider =>
  async (ctx, request) => {
    requireSuggestibleInput(request);
    const type = request.itemType;
    const bagKey = ITEM_ATTRIBUTE_KEY[type];
    const vocabulary = await (deps.vocabulary ?? itemVocabulary)();

    // Which wanted fields one decision question can answer.
    const attributeOf = (
      wanted: SuggestibleField,
    ): ConstrainedAttribute | undefined =>
      CONSTRAINED_ITEM_ATTRIBUTES[type].find(
        (a) =>
          a.field === wanted.field &&
          a.on === wanted.on &&
          fitsOneQuestion(a, vocabulary),
      );
    const decided: { wanted: SuggestibleField; a: ConstrainedAttribute }[] = [];
    const rest: SuggestibleField[] = [];
    for (const wanted of request.wanted) {
      const a = attributeOf(wanted);
      if (a === undefined) rest.push(wanted);
      else decided.push({ wanted, a });
    }

    const noun = type.toLowerCase();
    const questions: Record<string, DecisionQuestion> = {};
    for (const { a } of decided) {
      questions[questionKeyOf(a.field)] = closedFieldQuestion(
        a,
        vocabulary,
        // The wording `decision-suggestions.ts` measured.
        `Which ${humanField(a.field)} is this ${noun}? Choose ` +
          `${NOT_DETERMINABLE} unless it is well known or follows clearly ` +
          "from the name and producer.",
        "Cannot be told from the name and producer alone.",
      );
    }
    const brand = request.brandName === null ? "" : ` by ${request.brandName}`;
    const [decisionSettled, generativeSettled] = await Promise.allSettled([
      decided.length === 0
        ? Promise.resolve<DecisionResponse | null>(null)
        : deps.suggestion(ctx).decide({
            input: [
              {
                kind: "text",
                text: `A ${noun}: "${request.name.trim()}"${brand}.`,
              },
            ],
            questions,
          }),
      rest.length === 0 || deps.generative === null
        ? Promise.resolve(null)
        : deps.generative(ctx, { ...request, wanted: rest }),
    ]);
    if (decisionSettled.status === "rejected") throw decisionSettled.reason;
    if (generativeSettled.status === "rejected") throw generativeSettled.reason;
    const response = decisionSettled.value;
    const generated = generativeSettled.value;

    // The decider's closed fields, at p ≥ 0.5.
    const answer: Record<string, unknown> = {};
    const bag: Record<string, unknown> = {};
    const confidences: Record<string, FieldConfidence> = {};
    for (const { a } of decided) {
      const value = closedFieldValue(
        response?.answers[questionKeyOf(a.field)],
        a,
        vocabulary,
      );
      if (value === null) continue;
      (a.on === "input" ? answer : bag)[a.field] = value.value;
      confidences[a.field] = value.confidence;
    }
    answer[bagKey] = bag;
    const kept = keepWanted(type, answer, {
      known: request.known,
      wanted: decided.map((d) => d.wanted),
    });

    // The generative pass's fields beside them (already `keepWanted` there).
    const fromGenerative =
      generated === null || generated.abstained ? {} : generated.defaults;
    const defaults: Record<string, unknown> = {};
    for (const source of [kept, fromGenerative]) {
      for (const [key, value] of Object.entries(source)) {
        if (key === bagKey || key === FIELD_CONFIDENCE_KEY) continue;
        defaults[key] = value;
      }
    }
    const mergedBag = {
      ...asRecord(kept[bagKey]),
      ...asRecord(fromGenerative[bagKey]),
    };
    if (Object.keys(mergedBag).length > 0) defaults[bagKey] = mergedBag;
    const keptConfidences = Object.fromEntries(
      Object.entries(confidences).filter(
        ([field]) =>
          field in asRecord(kept[bagKey]) ||
          (field in kept && field !== bagKey),
      ),
    );
    const filled =
      Object.keys(defaults).filter((k) => k !== bagKey).length +
      Object.keys(mergedBag).length;
    if (Object.keys(keptConfidences).length > 0) {
      defaults[FIELD_CONFIDENCE_KEY] = keptConfidences;
    }
    return {
      abstained: filled === 0,
      note: null,
      defaults,
      model: response?.model ?? generated?.model ?? DECISION_MODEL,
    };
  };

/**
 * Needs no generative provider: without one, wanted free fields stay blank
 * (L26), so it installs whenever the decider does (L18).
 */
export const itemSuggestionsDecision: DecisionBuilder<
  ItemSuggestionsProvider
> = ({ decider, generative }) =>
  decisionItemSuggestions({
    suggestion: decider("suggestion_decision"),
    generative:
      generative === null ? null : providerItemSuggestions(generative),
  });
