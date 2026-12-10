/**
 * The README's closed-field numbers, reproduced through the shipped
 * implementation (decisions build, D.2 acceptance).
 *
 * `fixtures/decision-bakeoff-answers.jsonl` holds `gemini-decision-1`'s stored
 * answers for the 64 fixture labels, and `decision-bakeoff-reads.jsonl` the
 * three generative reads beside them. A fake label decider replays the stored
 * `c_<field>` answers under the implementation's own question keys, and a fake
 * generative read returns the three reads' vote, so nothing calls an API.
 * Scored against `LABELLED` with `consensus.ts`'s `same`, over the closed
 * fields of the 49 legible photos, as `decision-score.ts` scores them.
 *
 * The README's row is "Decision 1 `choice`, check under 0.7": 75.9% right and
 * 0% wrong without a "check", over 108 fields. The implementation's L7 mapping
 * makes p ≥ 0.7 `sure` or `likely` (no "check") and drops p < 0.5 rather than
 * flagging it, so the unflagged columns must match exactly and the rest moves
 * between "check" and "omitted".
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  type Ctx,
  FIELD_CONFIDENCE_KEY,
  type ItemType,
  REFERENCE_KINDS,
  ValidationError,
} from "@cellar-assistant/contracts";
import { describe, expect, it } from "vitest";
import { LABELLED } from "../../../../scripts/fixtures/corpus/labelled.ts";
import { get, same } from "../../../eval/models/consensus.ts";
import type { Answer } from "../../../eval/models/decisions.ts";
import { selectReferenceRows } from "../../reference-rows.ts";
import { withTestDb } from "../../testing.ts";
import type { DecisionAnswer } from "../decider-types.ts";
import { voteLabelReads } from "../label-vote.ts";
import {
  CONSTRAINED_ITEM_ATTRIBUTES,
  type ItemVocabulary,
} from "../vocabulary.ts";
import { decisionItemDefaults, questionKeyOf } from "./item-defaults.ts";

const fixture = (name: string) =>
  readFileSync(
    fileURLToPath(
      new URL(`../../../eval/models/fixtures/${name}`, import.meta.url),
    ),
    "utf8",
  )
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);

type DecisionRow = {
  key: string;
  type: ItemType;
  answers?: Record<string, Answer>;
};
type ReadRow = {
  variant: string;
  key: string;
  answer?: Record<string, unknown> | null;
};

/** The eval wrapper's snake_case answer, as the provider returns it. */
const toDecisionAnswer = (a: Answer): DecisionAnswer | null =>
  a.type === "choice"
    ? {
        type: "choice",
        value: a.choice,
        probabilities: a.probabilities,
        confidence: a.confidence,
      }
    : null;

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const ctx = { viewerId: "replay" } as unknown as Ctx;

type Tally = {
  rightUnflagged: number;
  wrongUnflagged: number;
  rightCheck: number;
  wrongCheck: number;
  omitted: number;
};

const replay = async (honourRefusals: boolean) => {
  const vocabulary = await withTestDb(async (db) => {
    const out: Record<string, readonly string[]> = {};
    for (const kind of REFERENCE_KINDS) {
      out[kind] = (await selectReferenceRows(db, kind)).map((r) => r.value);
    }
    return out as ItemVocabulary;
  });
  const decisions = new Map<string, DecisionRow>();
  for (const row of fixture(
    "decision-bakeoff-answers.jsonl",
  ) as DecisionRow[]) {
    if (row.answers !== undefined) decisions.set(row.key, row);
  }
  const reads = new Map<string, Record<string, unknown>[]>();
  for (const row of fixture("decision-bakeoff-reads.jsonl") as ReadRow[]) {
    if (row.variant.split("@")[0] !== "prod" || !row.answer) continue;
    reads.set(row.key, [...(reads.get(row.key) ?? []), row.answer]);
  }

  const t: Tally = {
    rightUnflagged: 0,
    wrongUnflagged: 0,
    rightCheck: 0,
    wrongCheck: 0,
    omitted: 0,
  };
  for (const [key, row] of decisions) {
    const truth = LABELLED[key];
    const answers = reads.get(key) ?? [];
    if (truth?.legible !== true || answers.length === 0) continue;
    const type = row.type;
    const closed = CONSTRAINED_ITEM_ATTRIBUTES[type];
    const checks: [string, unknown][] = [];
    for (const a of closed) {
      const want = a.on === "input" ? truth.country : truth.attrs?.[a.field];
      if (want !== undefined && want !== null) checks.push([a.field, want]);
    }
    if (checks.length === 0) continue;

    const stored: Record<string, DecisionAnswer> = {};
    for (const a of closed) {
      const answer = row.answers?.[`c_${a.field}`];
      const converted = answer === undefined ? null : toDecisionAnswer(answer);
      if (converted !== null) stored[questionKeyOf(a.field)] = converted;
    }
    const refused =
      answers.filter((a) => a.labelIsLegible === false).length * 2 >
      answers.length;
    const provider = decisionItemDefaults({
      photo: () => ({
        name: "gemini-decisions",
        // Type is not in the stored answers; 64 of 64 were right
        // (`decision-type.ts`), so the replay answers the true type.
        decide: async () => ({
          answers: {
            item_type: {
              type: "choice",
              value: type,
              probabilities: { [type]: 0.99 },
              confidence: 0.99,
            },
          },
          inputTokens: 0,
          model: "replay",
        }),
      }),
      label: () => ({
        name: "gemini-decisions",
        decide: async () => ({
          answers: stored,
          inputTokens: 0,
          model: "replay",
        }),
      }),
      read: () => async () => {
        if (honourRefusals && refused) {
          throw new ValidationError("replayed refusal", "NOTHING_READ");
        }
        return {
          defaults: voteLabelReads(type, answers.slice(0, 3)),
          raw: "{}",
          model: "replay",
          confidence: 0.5,
        };
      },
      loadImages: async (_c, ids) => ids.map(() => JPEG),
      vocabulary: async () => vocabulary,
    });
    let defaults: Record<string, unknown> | null = null;
    try {
      defaults = (
        await provider(ctx, {
          itemType: type,
          frontLabelImageId: key,
          backLabelImageId: null,
          barcode: null,
          barcodeType: null,
        })
      ).defaults;
    } catch (error) {
      if (!(honourRefusals && refused)) throw error;
    }
    const words = (defaults?.[FIELD_CONFIDENCE_KEY] ?? {}) as Record<
      string,
      string
    >;
    for (const [field, want] of checks) {
      const value = defaults === null ? undefined : get(defaults, type, field);
      if (value === undefined || value === null) t.omitted++;
      else if (words[field] === "check")
        same(field, value, want) ? t.rightCheck++ : t.wrongCheck++;
      else same(field, value, want) ? t.rightUnflagged++ : t.wrongUnflagged++;
    }
  }
  const total = Object.values(t).reduce((s, x) => s + x, 0);
  const pct = (x: number) => Number(((100 * x) / total).toFixed(1));
  return {
    fields: total,
    rightUnflagged: pct(t.rightUnflagged),
    wrongUnflagged: pct(t.wrongUnflagged),
    rightCheck: pct(t.rightCheck),
    wrongCheck: pct(t.wrongCheck),
    omitted: pct(t.omitted),
  };
};

describe("label_decision replay over the stored fixture answers", () => {
  it("reproduces the README's closed-field numbers", async () => {
    const scored = await replay(false);
    console.log("closed fields, replayed:", scored);
    expect(scored.fields).toBe(108);
    expect(scored.rightUnflagged).toBe(75.9);
    expect(scored.wrongUnflagged).toBe(0);
  });

  it("with the reads' refusals honoured (L8), nothing is wrong unflagged", async () => {
    const scored = await replay(true);
    console.log("closed fields, refusals honoured:", scored);
    expect(scored.fields).toBe(108);
    expect(scored.wrongUnflagged).toBe(0);
  });
});
