# Model evals

Paid evals of the Gemini seams against real Vertex, run by hand. They are not
tests and nothing runs them in CI.

| Script | Seam | Ground truth |
|---|---|---|
| `label-bakeoff.ts` | label read (`providerItemDefaults`) | the 64 photos in `scripts/fixtures/photos`, read by a person into `scripts/fixtures/corpus/labelled.ts` |
| `suggestions-bakeoff.ts` | detail suggestions (`providerItemSuggestions`) | the same labels' name and brand in, their country and attributes out |
| `score.ts` | either | names right / exact / ALL CAPS, fields right / wrong / omitted, cost and latency per variant |
| `consensus.ts` | label read, `--repeats N` | fields right or wrong, flagged "check" or not, when N reads are combined (and `voteLabelReads` itself at N=3) |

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

