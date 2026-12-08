# Model evals

Paid evals of the Gemini seams against real Vertex, run by hand. They are not
tests and nothing runs them in CI.

| Script | Seam | Ground truth |
|---|---|---|
| `label-bakeoff.ts` | label read (`providerItemDefaults`) | the 64 photos in `scripts/fixtures/photos`, read by a person into `scripts/fixtures/corpus/labelled.ts` |
| `suggestions-bakeoff.ts` | detail suggestions (`providerItemSuggestions`) | the same labels' name and brand in, their country and attributes out |
| `score.ts` | either | names right / exact / ALL CAPS, fields right / wrong / omitted, cost and latency per variant |
| `consensus.ts` | label read, `--repeats N` | fields right or wrong, flagged "check" or not, when N reads are combined (and `voteLabelReads` itself at N=3) |
| `decision-bakeoff.ts` | label read, checked by `gemini-decision-1` | one Decisions call per photo: `legible`, a `choice` per closed-vocabulary field, a yes/no on each field the first read filled |
| `decision-score.ts` | the above | the same outcomes for `single`, `shipped`, `verify τ` and `hybrid τ`, plus calibration tables and `legible` against the answer key |

### The decision model (`decisions.ts`)

`gemini-decision-1` is on the Gemini Developer API only (Vertex answered 404
for it on 2026-12-07), so these two scripts sign in with an AI Studio key in
`GEMINI_API_KEY`, not ADC. It bills input tokens only ($0.10 per million).

```bash
bun src/eval/models/label-bakeoff.ts --variants prod --repeats 3 --max-usd 0.5 --out /tmp/reads.jsonl
GEMINI_API_KEY=… bun src/eval/models/decision-bakeoff.ts --reads /tmp/reads.jsonl --max-usd 0.1 --out /tmp/decisions.jsonl
bun src/eval/models/decision-score.ts /tmp/decisions.jsonl --reads /tmp/reads.jsonl
```

`--dry-run` builds every request (checking each vocabulary's option ids) and
prints the first, with no key and no call.

Both bake-offs send production's own prompt and schema; a variant changes only
the model, thinking level or media resolution (`VARIANTS` in each script). To
test a prompt change, make it in `src/lib/ai/prompts.ts` and run `prod` twice.

```bash
gcloud auth application-default login     # once; the scripts use ADC, not the service-account key
bun src/eval/models/label-bakeoff.ts --variants prod,prod-repeat --max-usd 1 --out /tmp/labels.jsonl
bun src/eval/models/score.ts /tmp/labels.jsonl --wrongs --by-field
```

Every call is appended to the JSONL as it returns and `--max-usd` stops new
calls once the running cost reaches it (rates in `vertex.ts`, standing 2027
prices). A label read is about 0.2 cents on `gemini-3.5-flash-lite` and 1.7 on
`gemini-3.5-flash` at its default thinking.

**Read the numbers with the noise floor in mind:** two identical runs differ
by about ±4 points on fields right. Many "wrong" fields are disagreements with
the answer key (Wunderbräu against Wunderbraeu, a short brand against a legal
name), so read `--wrongs` before trusting a gap. Latency varies with Vertex's
load by the hour and is only comparable within one run.

## 2026-12-06 results

Run before and after the change that moved the label read to
`gemini-3.5-flash-lite` and rewrote its prompt; $8.30 in all.

| Label read | Name right | Fields right | Fields wrong | Cents per label |
|---|---|---|---|---|
| `gemini-3.5-flash`, old prompt, default thinking (old production) | 88% | 69–73% | 3–4% | 1.72 |
| `gemini-3.5-flash`, old prompt, thinking LOW | 84% | 82% | 4% | 0.89 |
| `gemini-3.8-flash`, old prompt, thinking LOW | 84% | 72% | 3% | 0.88 |
| `gemini-3.5-flash-lite`, old prompt | 76–78% | 82–83% | 4–5% | 0.18 |
| `gemini-3.5-flash-lite`, new prompt, thinking LOW (new production) | 94% | 87% | 5–7% | 0.17 |

The old prompt's "do not tidy the product name" made Flash-Lite copy labels in
capitals with their marketing text; the new one asks for brand plus product in
ordinary case. It also adds ABV, which the schema had nowhere to put (14 labels
showed one), and stops the `description` inventing tasting notes.

Item suggestions on `gemini-3.5-flash-lite`: thinking LOW took fields right
from 56% to 69% (wrong 4% to 6%); a rewritten prompt did not help. One call at
default thinking looped to 65,521 output tokens, which is why every Gemini call
now carries `maxOutputTokens` (`GEMINI_MAX_OUTPUT_TOKENS`).

Not measured: menu extraction and recipe photos (still "high"), and the new
label prompt on a local gemma model.

## 2026-12-07: three reads per label

`label-bakeoff.ts --variants prod --repeats 5` ($0.57), scored by
`consensus.ts` on the 49 legible labels (193 fields). "Wrong, sure" is a wrong
value the form pre-fills without asking the person to look.

| Reads, policy | Right | Wrong, sure | Right, "check" | Wrong, "check" | Omitted |
|---|---|---|---|---|---|
| 1 (the model's own fieldConfidence) | 85.5% | 5.7% | 0% | 0% | 8.8% |
| 3, majority value, "check" unless unanimous (shipped) | 82.9% | 3.6% | 4.7% | 2.1% | 6.7% |
| 5, the same | 82.4% | 3.1% | 4.7% | 3.1% | 6.7% |

The vote fixes one-off slips (a brand typo, a white wine read as red once,
an ABV only one read found) and flags what the model is torn on (red or white,
saison or wild ale, a one-kanji sake brand). The model's own confidence marked
those same wrong values "sure". The seven fields still wrong at three reads are
wrong the same way in every read: one real misread (blackletter "Les
Arromans"), five debatable against the answer key ("BLEND" against
"RED_BLEND", a brand against the legal producer name), and one answer-key
error (`x_s025` prints 52.7%, the key says 55).


## 2026-12-07: `gemini-decision-1` on the label read

One Decisions call per photo over the 64 fixture labels ($0.018 in all,
0.029¢ and p50 600 ms a call, about 2,900 input tokens at `medium`), scored
against three fresh `prod` reads of the same photos ($0.34) on the 49 legible
labels. "Wrong, sure" is a wrong value pre-filled without a "check".

| Fields | Policy | Right, sure | Wrong, sure | Right, check | Wrong, check | Omitted |
|---|---|---|---|---|---|---|
| closed vocabulary (108) | one read | 88.9% | 1.9% | 0% | 0% | 9.3% |
| | three-read vote (shipped) | 86.1% | 0.9% | 0.9% | 3.7% | 8.3% |
| | Decision 1 `choice`, check under 0.5 | 88.0% | 0.9% | 6.5% | 0.9% | 3.7% |
| | Decision 1 `choice`, check under 0.7 | 75.9% | 0% | 18.5% | 1.9% | 3.7% |
| free (85: brand, region, vintage, ABV) | one read | 84.7% | 7.1% | 0% | 0% | 8.2% |
| | three-read vote (shipped) | 82.4% | 4.7% | 3.5% | 2.4% | 7.1% |
| | one read, Decision 1 yes/no "is this right?", check under 0.9 | 57.6% | 7.1% | 27.1% | 0% | 8.2% |

- **Closed vocabulary: Decision 1 reading the field itself does as well as the
  vote or better** — every choice at confidence 0.8 or above was right (70 of
  70), and it fills more fields (3.7% omitted against 8.3%). One field is 0.9%,
  so treat the gaps between rows as a few fields each.
- **Free fields: the yes/no check does not work.** Its probability does not
  separate the read's right values from its wrong ones (values it scored
  0.95–1.00 were right 90.5% of the time, those at 0.20–0.40 all right), so
  raising the bar flags right values and catches no wrong ones.
- **`legible` is weak**: at 0.5 it passed 10 of the 15 illegible photos, where
  the generative read refuses 12 of 15.

## 2026-12-07: "Suggest details" on `gemini-decision-1`

`decision-suggestions.ts`: the same 49 legible labels' name and brand in, one
`choice` per closed-vocabulary field out, in one text-only call. Beside a
fresh `suggestions-bakeoff.ts --variants prod` run, scored by
`score.ts --fields-only`:

| Variant | Right | Wrong | Omitted | ¢ per item | p50 |
|---|---|---|---|---|---|
| Flash-Lite, thinking LOW (production) | 64% | 5% | 31% | 0.18 | 9.9 s |
| Decision 1, every choice | 81% | 2% | 18% | 0.02 | 0.21 s |
| Decision 1, confidence ≥ 0.7 | 73% | 1% | 26% | 0.02 | 0.21 s |

## 2026-12-07: item type, hinted reads, and "will I like this?"

**Item type from the photo** (`decision-type.ts`, all 64 photos, one `choice`
over the six types plus NONE, `low` resolution): Decision 1 64/64 right,
including the 15 with no readable label, 0.004¢ and p50 0.27 s on its own
(2.6 s while sharing the run with Flash-Lite). Flash-Lite with an enum schema:
also 64/64, 0.038¢, p50 4.7 s. Onboarding can pick the type itself.

**Hinted reads** (`label-bakeoff.ts --variants prod-hinted --hints
<decisions.jsonl>`: the decision model's `c_` choices at 0.5 or above added to
the label prompt, three reads): fields right 87–88% against 86–87% plain,
wrong 4–5% against 5–6%, and the shipped vote's wrong-but-sure the same 2.6%.
Within the ±4-point noise floor: the hint does not fix the free fields, which
are where the read's errors are.

**"Will I like this?"** (`decision-taste.ts`, one person's 192 rated items,
five folds; mostly beer, ratings 0.5–5, most between 3 and 4.5):

| Policy | Mean abs error | Spearman | Pairs in order |
|---|---|---|---|
| the person's mean | 0.78 | −0.09 | 50.0% |
| mean of the same style | 0.72 | 0.31 | 63.2% |
| same producer's mean | 0.80 | 0.21 | 59.3% |
| Flash-Lite, one call per fold | 0.72 | 0.37 | 64.2% |
| Decision 1, one `score` per item | 0.70 | 0.37 | 64.1% |

Both models are only a little better than "the average of that style": the
signal in one person's ratings is mostly style. Decision 1 ranks a 38-item
fold in 0.3 s for 0.1¢ (Flash-Lite 2–7 s, 0.4¢).
