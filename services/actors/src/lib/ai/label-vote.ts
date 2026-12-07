/**
 * Combines several reads of the same label into one answer, by majority.
 *
 * Measured 2026-12-07 (`src/eval/models/consensus.ts`, five reads of each of
 * the fixture corpus's 64 hand-read labels on `gemini-3.5-flash-lite`): a
 * single read pre-filled a wrong value, marked sure, in 5.7% of fields. With
 * three reads, taking the most common value and marking a field "check"
 * whenever the reads did not all give it, that fell to 3.6%. The vote fixes
 * the one-off slips (a typo in a brand, a white wine read as red once) and
 * flags what the model is genuinely torn on (red or white, saison or wild
 * ale, a brand in one kanji). The model's own `fieldConfidence` cannot do
 * this: it marked those same wrong values "sure". What is left after three
 * reads are errors the model makes identically every time, which more reads
 * do not catch. Two reads cannot break a tie and five added little.
 *
 * Only the fields that carry a value from a closed set or a short printed
 * fact are voted on. `name` and `description` are written fresh on every
 * read, so their wording differs whether or not the reads agree; they are
 * taken from the base read, as is everything else this module does not name.
 */
import { ITEM_ATTRIBUTE_KEY, type ItemType } from "@cellar-assistant/contracts";

/** Keys of the answer that are not voted on, at the top level. */
const NOT_VOTED = new Set([
  "name",
  "description",
  "confidence",
  "fieldConfidence",
]);

const filled = (v: unknown): boolean =>
  v !== undefined && v !== null && !(typeof v === "string" && v.trim() === "");

const norm = (v: unknown): string =>
  String(v)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * Whether two reads gave the same value. A brand name counts as the same when
 * one contains the other ("Coopers" and "Coopers Brewery"); the base read's
 * spelling is kept either way.
 */
export const sameReading = (field: string, a: unknown, b: unknown): boolean => {
  if (!filled(a) || !filled(b)) return false;
  if (typeof a === "number" || typeof b === "number") {
    return Math.abs(Number(a) - Number(b)) < 0.05;
  }
  const x = norm(a);
  const y = norm(b);
  if (x === y) return true;
  return (
    (field === "brandName" || field === "region") &&
    x !== "" &&
    y !== "" &&
    (x.includes(y) || y.includes(x))
  );
};

type Vote = { readonly value: unknown; readonly unanimous: boolean } | null;

/**
 * The most common value among `values` (one per read), preferring the base
 * read's (`values[0]`) on a tie. `null` when no read filled it. `unanimous`
 * only when every read filled it with the same value.
 */
export const voteField = (field: string, values: readonly unknown[]): Vote => {
  const groups: { value: unknown; n: number }[] = [];
  for (const v of values) {
    if (!filled(v)) continue;
    const group = groups.find((g) => sameReading(field, g.value, v));
    if (group === undefined) groups.push({ value: v, n: 1 });
    else group.n++;
  }
  let top: { value: unknown; n: number } | undefined;
  for (const g of groups) if (top === undefined || g.n > top.n) top = g;
  if (top === undefined) return null;
  return { value: top.value, unanimous: top.n === values.length };
};

const record = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};

/**
 * One `defaults` object from several, each already parsed, normalised and
 * checked against the vocabulary. `reads[0]` is the base: its name,
 * description and overall confidence are kept. Every voted field takes the
 * majority value and keeps the base read's confidence when all reads agree;
 * otherwise it is marked "check", so the form asks the person to look.
 */
export const voteLabelReads = (
  type: ItemType,
  reads: readonly Record<string, unknown>[],
): Record<string, unknown> => {
  const [base] = reads;
  if (base === undefined) throw new Error("voteLabelReads: no reads");
  if (reads.length === 1) return base;
  const bagKey = ITEM_ATTRIBUTE_KEY[type];
  const out: Record<string, unknown> = { ...base };
  const baseConfidence = record(base.fieldConfidence);
  const confidence: Record<string, unknown> = {};
  const decide = (field: string, values: unknown[]): unknown => {
    const vote = voteField(field, values);
    if (vote === null) return undefined;
    const own = baseConfidence[field];
    if (!vote.unanimous) confidence[field] = "check";
    else if (own !== undefined) confidence[field] = own;
    return vote.value;
  };

  const topKeys = new Set(reads.flatMap((r) => Object.keys(r)));
  for (const key of topKeys) {
    if (NOT_VOTED.has(key) || key === bagKey) continue;
    const value = decide(
      key,
      reads.map((r) => r[key]),
    );
    // No read filled it: the base read's own empty value (`null` for a
    // country outside the vocabulary) stays as it was.
    if (value !== undefined) out[key] = value;
  }
  const bags = reads.map((r) => record(r[bagKey]));
  const bagKeys = new Set(bags.flatMap((b) => Object.keys(b)));
  const bag: Record<string, unknown> = { ...record(base[bagKey]) };
  for (const key of bagKeys) {
    const value = decide(
      key,
      bags.map((b) => b[key]),
    );
    if (value !== undefined) bag[key] = value;
  }
  if (Object.keys(bag).length > 0) out[bagKey] = bag;

  // The fields not voted on keep the base read's own confidence.
  for (const field of NOT_VOTED) {
    if (field in baseConfidence && filled(base[field])) {
      confidence[field] = baseConfidence[field];
    }
  }
  if (Object.keys(confidence).length > 0) out.fieldConfidence = confidence;
  else delete out.fieldConfidence;
  return out;
};
