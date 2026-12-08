/**
 * The decision-backed `flavour_tags` seam (decisions build, part E.3), asking
 * `flavour_tag_decision`.
 *
 * One `noul` per lexicon tag the item's type allows (`FLAVOUR_TAGS` masked by
 * `types`), with the drinker's note as the only input. A tag is picked at
 * p ≥ {@link FLAVOUR_TAG_FLOOR}; then {@link mostSpecific} drops a picked tag
 * whose words all appear in another picked tag; then tags already on the log
 * are removed, and at most `MAX_FLAVOUR_SUGGESTIONS` are kept, most probable
 * first. Measured (P5, `src/eval/models/README.md`): 100% precision at 100%
 * recall on 64 notes, against today's 99.4% / 98.9% (L47).
 *
 * L27: `tag` is the lexicon label through `normaliseCheckInTag`; `evidence` is
 * the note's own words that match the tag's words, or `""` when the note said
 * it in other words. `groundFlavourTags` does not apply: the vocabulary is
 * fixed, so there is no invented tag to drop.
 *
 * Needs no generative provider (L18). With the key set, a failed decision call
 * fails the suggestion; nothing here swallows an error (L5, L42).
 */
import {
  FLAVOUR_TAGS,
  type FlavourTag,
  type FlavourTagSuggestionDto,
  type ItemType,
  MAX_FLAVOUR_SUGGESTIONS,
  normaliseCheckInTag,
} from "@cellar-assistant/contracts";
import {
  type FlavourTagSuggester,
  NO_FLAVOUR_TAGS,
  noteIsWorthAsking,
} from "../../flavour-tags.ts";
import type {
  DecisionBuilder,
  DecisionQuestion,
  MeteredDecider,
} from "../decider-types.ts";

/** P5's floor (L47). */
export const FLAVOUR_TAG_FLOOR = 0.5;

/** The lexicon tags an item type allows. */
export const flavourTagsFor = (type: ItemType): readonly FlavourTag[] =>
  FLAVOUR_TAGS.filter((t) => t.types.includes(type));

/** A tag's question key: lexicon ids are already `[a-z][a-z0-9_]*`. */
export const flavourQuestionKey = (tag: FlavourTag): string => `t_${tag.id}`;

/** The question P5 measured, one per tag. */
export const flavourTagQuestion = (tag: FlavourTag): DecisionQuestion => ({
  type: "noul",
  instructions:
    "Does the note itself say the drink tasted, smelled or felt " +
    `"${tag.label.toLowerCase()}" (or an obvious form of that word)? Only ` +
    "what the note says, not what this drink usually tastes like.",
  whenTrue: "The note says it.",
  whenFalse: "The note does not say it.",
});

/** The input P5 measured. */
export const flavourNoteInput = (type: ItemType, note: string): string =>
  `A ${type.toLowerCase()} drinker's note:\n"""\n${note}\n"""`;

const lexiconWords = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);

/**
 * "Chocolate" beside "milk chocolate", "apple" beside "green apple": the
 * decider says yes to both when the note names only the specific one. Keep the
 * specific tag: drop any picked tag whose words all appear in another picked
 * tag. Order is kept.
 */
export const mostSpecific = (tags: readonly string[]): string[] =>
  tags.filter((t) => {
    const own = lexiconWords(t);
    return !tags.some((u) => {
      if (u === t) return false;
      const other = lexiconWords(u);
      return own.every((w) => other.includes(w));
    });
  });

/* -------------------------------------------------------------------------- */
/* Evidence (L27)                                                              */
/* -------------------------------------------------------------------------- */

/** A note word as written, with its comparable form. */
type NoteWord = { readonly text: string; readonly key: string };

const noteWords = (note: string): NoteWord[] =>
  (note.match(/[\p{L}\p{N}]+(?:['’]\p{L}+)*/gu) ?? []).map((text) => ({
    text,
    key: text.toLowerCase(),
  }));

/** "cherries" and "cherry" share `cher`. */
const STEM = 4;
/** "oak" → "oaky", "smoke" → "smokey". */
const MAX_SUFFIX = 2;

/** A note word is a form of a tag word: the same, a shared stem, or a short suffix. */
const formOf = (tagWord: string, noteWord: string): boolean =>
  noteWord === tagWord ||
  (tagWord.length >= STEM &&
    noteWord.length >= STEM &&
    noteWord.slice(0, STEM) === tagWord.slice(0, STEM)) ||
  (noteWord.startsWith(tagWord) &&
    noteWord.length - tagWord.length <= MAX_SUFFIX);

/**
 * The note's own words for a tag: for each of the tag's words, the first note
 * word that is a form of it, in the note's order and as the drinker wrote
 * them. `""` unless every tag word is found: a paraphrase has no evidence.
 */
export const flavourEvidence = (note: string, tag: string): string => {
  const words = noteWords(note);
  const picked = new Set<number>();
  for (const tagWord of lexiconWords(tag)) {
    const at = words.findIndex((w) => formOf(tagWord, w.key));
    if (at === -1) return "";
    picked.add(at);
  }
  return [...picked]
    .sort((a, b) => a - b)
    .map((i) => words[i]?.text ?? "")
    .join(" ");
};

/* -------------------------------------------------------------------------- */
/* The implementation                                                          */
/* -------------------------------------------------------------------------- */

/**
 * An existing tag as `normaliseCheckInTag` compares it, without its length
 * check: an over-long tag cannot be on a log, so it is never a lexicon label,
 * and throwing on it would fail a suggestion over nothing.
 */
const comparableTag = (tag: string): string =>
  String(tag).trim().replace(/\s+/g, " ").toLowerCase();

export const decisionFlavourTags =
  (decider: MeteredDecider): FlavourTagSuggester =>
  async (ctx, request): Promise<FlavourTagSuggestionDto> => {
    if (!noteIsWorthAsking(request.note)) return NO_FLAVOUR_TAGS;
    const allowed = flavourTagsFor(request.itemType);
    if (allowed.length === 0) return NO_FLAVOUR_TAGS;

    const response = await decider(ctx).decide({
      input: [
        {
          kind: "text",
          text: flavourNoteInput(request.itemType, request.note),
        },
      ],
      questions: Object.fromEntries(
        allowed.map((t) => [flavourQuestionKey(t), flavourTagQuestion(t)]),
      ),
    });

    // Only the asked tags are read: an answer under any other key is ignored,
    // so a tag outside the type's mask can never be suggested.
    const picked: { tag: string; p: number }[] = [];
    for (const t of allowed) {
      const answer = response.answers[flavourQuestionKey(t)];
      if (answer?.type !== "noul") continue;
      if (!(answer.probability >= FLAVOUR_TAG_FLOOR)) continue;
      const tag = normaliseCheckInTag(t.label);
      if (tag === null) continue;
      picked.push({ tag, p: answer.probability });
    }

    const specific = new Set(mostSpecific(picked.map((x) => x.tag)));
    const taken = new Set(request.existing.map(comparableTag));
    const tags = picked
      .filter((x) => specific.has(x.tag) && !taken.has(x.tag))
      .sort((a, b) => b.p - a.p)
      .slice(0, MAX_FLAVOUR_SUGGESTIONS)
      .map((x) => ({
        tag: x.tag,
        evidence: flavourEvidence(request.note, x.tag),
      }));
    return { abstained: tags.length === 0, tags };
  };

/** Needs no generative provider (L18): it installs with the key alone. */
export const flavourTagsDecision: DecisionBuilder<FlavourTagSuggester> = ({
  decider,
}) => decisionFlavourTags(decider("flavour_tag_decision"));
