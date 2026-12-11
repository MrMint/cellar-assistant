/**
 * The decision-backed `item_defaults` seam (decisions build, part D.2).
 *
 * It wraps today's generative label read (`providerItemDefaults`, three reads
 * and a vote) and adds two calls to `gemini-decision-1`:
 *
 * 1. **Type first** (`photo_decision`, front label at `low`): one `choice` over
 *    the six item types plus `NONE`. Another type at p ≥ 0.9 returns at once
 *    with `{defaults: {}, detectedItemType}` — F-77's contract, which the
 *    client already re-runs on — so three generative reads are not spent
 *    reading a beer against the wine prompt.
 * 2. **Closed fields** (`label_decision`, both labels at `medium`), run beside
 *    the generative reads: one `choice` per closed-vocabulary field over its
 *    allowed values plus `NOT_DETERMINABLE`. Measured on the 49 legible fixture
 *    labels, every choice at 0.8 or above was right, and it fills more fields
 *    than the vote (`src/eval/models/README.md`).
 *
 * The merge (D.2(c)): a refusal or an illegible label from the generative read
 * stands, and the decision answers are thrown away (L8: the decider passed 10 of
 * 15 unreadable photos). Otherwise each closed field takes the decider's value
 * at p ≥ 0.5, with its field confidence from L7, and is blank on
 * `NOT_DETERMINABLE` or below the floor; free fields keep the vote. A field
 * whose vocabulary is too big for one question (over 254 values, plus
 * `NOT_DETERMINABLE`) stays on the vote.
 *
 * With the key set, a failed decision call fails the read: no partial result
 * and no generative fallback (L5). Nothing here swallows an error (L42).
 */
import {
  FIELD_CONFIDENCE_KEY,
  type FieldConfidence,
  ITEM_ATTRIBUTE_KEY,
  ITEM_TYPES,
  type ItemType,
} from "@cellar-assistant/contracts";
import {
  type ItemDefaultsProvider,
  type ItemDefaultsRequest,
  type ItemDefaultsResult,
  requireExtractableInput,
} from "../../item-defaults.ts";
import type {
  DecisionAnswer,
  DecisionBuilder,
  DecisionImage,
  DecisionQuestion,
  DecisionResponse,
  MeteredDecider,
} from "../decider-types.ts";
import { GEMINI_IMAGE_MIMES, requireImageMime } from "../image-mime.ts";
import { type ImageLoader, presentIds } from "../images.ts";
import { parseModelJson } from "../json.ts";
import { providerItemDefaults } from "../seams.ts";
import {
  allowedValues,
  CONSTRAINED_ITEM_ATTRIBUTES,
  type ConstrainedAttribute,
  type ItemVocabulary,
  itemVocabulary,
  requireInVocabulary,
} from "../vocabulary.ts";

/* -------------------------------------------------------------------------- */
/* Shared with `./item-suggestions.ts`                                         */
/* -------------------------------------------------------------------------- */

/** The option a closed-field question offers for "the input does not say". */
export const NOT_DETERMINABLE = "NOT_DETERMINABLE";

/** The type question's option for "no drink of these kinds". */
export const NONE = "NONE";

/**
 * The most vocabulary values one `choice` can carry: the API takes 255
 * options, and one of them is {@link NOT_DETERMINABLE} (D.2(d)).
 */
export const MAX_DECISION_VALUES = 254;

/** A field is filled only at p ≥ 0.5 (L7). */
export const FIELD_FLOOR = 0.5;

/** The item type is believed only at p ≥ 0.9 (D.2(a), D.3). */
export const TYPE_FLOOR = 0.9;

/** L7: a decider probability in words; `null` is "leave the field blank". */
export const fieldConfidenceOf = (p: number): FieldConfidence | null => {
  if (p >= 0.9) return "sure";
  if (p >= 0.7) return "likely";
  if (p >= FIELD_FLOOR) return "check";
  return null;
};

/** "p" for a `choice` answer: the probability of the chosen value. */
export const choiceP = (answer: DecisionAnswer | undefined): number =>
  answer?.type === "choice" ? (answer.probabilities[answer.value] ?? 0) : 0;

/**
 * A question key for a field: question keys are `[a-z][a-z0-9_]*`, and
 * attribute keys are camelCase (`riceVariety`).
 */
export const questionKeyOf = (field: string): string =>
  `c_${field.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`;

/** `riceVariety` → "rice variety", as the measured questions said it. */
export const humanField = (field: string): string =>
  field.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);

/** Whether one question can carry this field's whole vocabulary (D.2(d)). */
export const fitsOneQuestion = (
  attribute: ConstrainedAttribute,
  vocabulary: ItemVocabulary,
): boolean =>
  allowedValues(attribute, vocabulary).length <= MAX_DECISION_VALUES;

/** A closed field's `choice`: its allowed values plus {@link NOT_DETERMINABLE}. */
export const closedFieldQuestion = (
  attribute: ConstrainedAttribute,
  vocabulary: ItemVocabulary,
  instructions: string,
  notDeterminable: string,
): DecisionQuestion => ({
  type: "choice",
  instructions,
  options: {
    ...Object.fromEntries(
      allowedValues(attribute, vocabulary).map((v) => [v, ""]),
    ),
    [NOT_DETERMINABLE]: notDeterminable,
  },
});

/**
 * The decider's value for one closed field, with its L7 confidence, or `null`
 * on `NOT_DETERMINABLE`, below the floor, or a value outside the vocabulary.
 */
export const closedFieldValue = (
  answer: DecisionAnswer | undefined,
  attribute: ConstrainedAttribute,
  vocabulary: ItemVocabulary,
): { readonly value: string; readonly confidence: FieldConfidence } | null => {
  if (answer?.type !== "choice" || answer.value === NOT_DETERMINABLE) {
    return null;
  }
  const confidence = fieldConfidenceOf(choiceP(answer));
  if (confidence === null) return null;
  if (!allowedValues(attribute, vocabulary).includes(answer.value)) return null;
  return { value: answer.value, confidence };
};

/* -------------------------------------------------------------------------- */
/* The type question                                                           */
/* -------------------------------------------------------------------------- */

/** Measured in `src/eval/models/decision-type.ts`: 64 of 64 right at `low`. */
export const ITEM_TYPE_QUESTION: DecisionQuestion = {
  type: "choice",
  instructions:
    "What kind of drink is the product in this photo? NONE if it shows no " +
    "wine, beer, spirit, coffee, sake or tea.",
  options: {
    ...Object.fromEntries(ITEM_TYPES.map((t) => [t, t.toLowerCase()])),
    [NONE]: "No drink of these kinds is shown.",
  },
};

const isItemTypeValue = (value: string): value is ItemType =>
  (ITEM_TYPES as readonly string[]).includes(value);

/** The type decision's answer when it is an item type at p ≥ 0.9, else `null`. */
export const sureItemType = (
  answer: DecisionAnswer | undefined,
): ItemType | null =>
  answer?.type === "choice" &&
  isItemTypeValue(answer.value) &&
  choiceP(answer) >= TYPE_FLOOR
    ? answer.value
    : null;

const decisionImage = (
  bytes: Uint8Array,
  resolution: DecisionImage["resolution"],
  where: string,
): DecisionImage => ({
  kind: "image",
  bytes,
  mimeType: requireImageMime(bytes, GEMINI_IMAGE_MIMES, where),
  resolution,
});

/* -------------------------------------------------------------------------- */
/* The merge                                                                   */
/* -------------------------------------------------------------------------- */

const asBag = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};

/**
 * D.2(c): the vote's defaults, with every closed field that fits one question
 * replaced by the decider's answer (or removed when it has none). Free fields
 * and their confidences are the vote's, untouched.
 */
export const mergeClosedFields = (
  type: ItemType,
  voted: Readonly<Record<string, unknown>>,
  answers: Readonly<Record<string, DecisionAnswer>>,
  vocabulary: ItemVocabulary,
): Record<string, unknown> => {
  const bagKey = ITEM_ATTRIBUTE_KEY[type];
  const defaults: Record<string, unknown> = { ...voted };
  const bag = asBag(voted[bagKey]);
  const confidences = asBag(voted[FIELD_CONFIDENCE_KEY]);
  for (const attribute of CONSTRAINED_ITEM_ATTRIBUTES[type]) {
    if (!fitsOneQuestion(attribute, vocabulary)) continue;
    const target = attribute.on === "input" ? defaults : bag;
    const decided = closedFieldValue(
      answers[questionKeyOf(attribute.field)],
      attribute,
      vocabulary,
    );
    if (decided === null) {
      delete target[attribute.field];
      delete confidences[attribute.field];
    } else {
      target[attribute.field] = decided.value;
      confidences[attribute.field] = decided.confidence;
    }
  }
  if (Object.keys(bag).length > 0) defaults[bagKey] = bag;
  else delete defaults[bagKey];
  if (Object.keys(confidences).length > 0) {
    defaults[FIELD_CONFIDENCE_KEY] = confidences;
  } else delete defaults[FIELD_CONFIDENCE_KEY];
  return defaults;
};

/** L20: the completion with `labelItemType` set to the type decision's value. */
const rawWithType = (raw: string, type: ItemType): string =>
  JSON.stringify({
    ...parseModelJson(raw, "item defaults"),
    labelItemType: type,
  });

/* -------------------------------------------------------------------------- */
/* The implementation                                                          */
/* -------------------------------------------------------------------------- */

export type DecisionItemDefaultsDeps = {
  /** `photo_decision`: the type question. */
  readonly photo: MeteredDecider;
  /** `label_decision`: the closed fields. */
  readonly label: MeteredDecider;
  /** Today's generative read, given the images this call already loaded. */
  readonly read: (images: readonly Uint8Array[]) => ItemDefaultsProvider;
  readonly loadImages: ImageLoader;
  readonly vocabulary?: () => Promise<ItemVocabulary>;
};

export const decisionItemDefaults =
  (deps: DecisionItemDefaultsDeps): ItemDefaultsProvider =>
  async (ctx, request: ItemDefaultsRequest): Promise<ItemDefaultsResult> => {
    requireExtractableInput(request);
    const vocabulary = await (deps.vocabulary ?? itemVocabulary)();
    const images = await deps.loadImages(
      ctx,
      presentIds(request.frontLabelImageId, request.backLabelImageId),
    );
    const [first] = images;
    if (first === undefined) {
      // `requireExtractableInput` passed, so a label id was given; a loader
      // that returns nothing for it is a broken loader, not an empty label.
      throw new Error("item_defaults: the image loader returned no image");
    }

    // (a) Type first, on the front label at low resolution — unless the
    // photo router already asked it of this photo (F-6, FR-3): one label
    // photo is one `photo_decision` charge. The router cuts at the same 0.9
    // floor as `sureItemType`, so its answer stands in for this one.
    const typed =
      request.routedItemType === undefined
        ? await deps.photo(ctx).decide({
            input: [decisionImage(first, "low", "photo_decision image 0")],
            questions: { item_type: ITEM_TYPE_QUESTION },
          })
        : null;
    const sureType =
      typed === null
        ? (request.routedItemType ?? null)
        : sureItemType(typed.answers.item_type);
    if (sureType !== null && sureType !== request.itemType) {
      return {
        defaults: {},
        raw: JSON.stringify({ labelItemType: sureType }),
        model: typed?.model ?? "photo router",
        confidence: 0,
        brandName: null,
        detectedItemType: sureType,
      };
    }

    // (b) The generative reads and the closed fields, in parallel.
    const noun = request.itemType.toLowerCase();
    const questions: Record<string, DecisionQuestion> = {};
    for (const attribute of CONSTRAINED_ITEM_ATTRIBUTES[request.itemType]) {
      if (!fitsOneQuestion(attribute, vocabulary)) continue;
      questions[questionKeyOf(attribute.field)] = closedFieldQuestion(
        attribute,
        vocabulary,
        // The wording `decision-bakeoff.ts` measured.
        `Which ${humanField(attribute.field)} is this ${noun}, judging from ` +
          `its label? Choose ${NOT_DETERMINABLE} unless the label shows it or ` +
          "it follows clearly from what the label shows.",
        "The label neither shows this nor makes it clear.",
      );
    }
    const [readSettled, labelSettled] = await Promise.allSettled([
      deps.read(images)(ctx, request),
      Object.keys(questions).length === 0
        ? Promise.resolve<DecisionResponse | null>(null)
        : deps.label(ctx).decide({
            input: [
              { kind: "text", text: `A photo of a ${noun}.\n` },
              ...images.map((bytes, i) =>
                decisionImage(bytes, "medium", `label_decision image ${i}`),
              ),
            ],
            questions,
          }),
    ]);

    // (c) A refusal or an illegible label stands; the decisions are discarded
    // (L8). Any other failure of the read fails the operation too.
    if (readSettled.status === "rejected") throw readSettled.reason;
    const voted = readSettled.value;
    // (e) A failed decision call fails the read: no partial result (L5).
    if (labelSettled.status === "rejected") throw labelSettled.reason;

    // The vote found another kind's label, and the decider was not sure of
    // the type: F-77 as today, nothing of it kept.
    const votedOther =
      voted.detectedItemType !== undefined &&
      voted.detectedItemType !== null &&
      voted.detectedItemType !== request.itemType;
    if (votedOther && sureType === null) return voted;

    const answers = labelSettled.value?.answers ?? {};
    const defaults = mergeClosedFields(
      request.itemType,
      votedOther ? {} : voted.defaults,
      answers,
      vocabulary,
    );
    requireInVocabulary(request.itemType, defaults, vocabulary);
    return {
      ...voted,
      defaults,
      raw: sureType === null ? voted.raw : rawWithType(voted.raw, sureType),
      // (c) `detectedItemType` from the type decision whenever it is sure, so
      // a read that named no kind no longer leaves it unknown.
      detectedItemType: sureType ?? voted.detectedItemType ?? null,
    };
  };

/**
 * Needs the generative provider: the free fields and the readable/refused
 * verdict are still the generative read's (L8, L16), so without it this
 * returns `null` and the seam stays unconfigured (L18).
 */
export const itemDefaultsDecision: DecisionBuilder<ItemDefaultsProvider> = ({
  decider,
  generative,
  loadImages,
}) =>
  generative === null
    ? null
    : decisionItemDefaults({
        photo: decider("photo_decision"),
        label: decider("label_decision"),
        read: (images) =>
          providerItemDefaults(generative, async () => [...images]),
        loadImages,
      });
