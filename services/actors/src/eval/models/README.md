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

## 2026-12-07: wave-2 gate probes (decisions build, part C)

One script per probe, each with `--dry-run` (no key, prints the request and
an estimate), `--seed` (default 20261207), `--max-usd` (a hard stop), and
`--out` for the per-case rows. Shared plumbing is `probe-lib.ts`. Sets the
probes generate or record are committed under
`scripts/fixtures/probe-sets/`; photos are Wikimedia Commons files listed in
`fixtures/probe-images.json` (credits in `fixtures/ATTRIBUTION.md`), fetched
into the gitignored `probe-images/` by `fetch-probe-images.ts`. The decider is
`gemini-decision-1` through `decisions.ts`; "today" is the production prompt
and schema on the production tier, on Vertex.

**Latency under concurrency.** The decider's p50 grows from ~0.2 s
single-flight to ~2.2–2.4 s with four requests in flight (P3, P6: timing is
per attempt, so it is not retries). Single-flight numbers are given next to
each run's. A seam that fans out a batch (menu lines) will see the second
figure.

Spend for the whole set: AI Studio $0.08 of the $2 cap; Vertex baselines and
set generation about $1.6.

### P3 · menu-match verifier (`p3-menu-match.ts`)

- **Set.** 138 synthetic menu lines from the demo catalogue
  (`demo-seed-data.ts`, seed 20261207): the name abbreviated or cut, a wine
  with its own vintage, a wine with another vintage, the producer plus an
  expression the catalogue lacks, products not in the catalogue, and the
  demo cocktails as menus print them. `--record` ran each through the real
  path (`routeFor` → `ItemSearchActor`/`RecipeSearchActor` →
  `planCandidates`) on this worktree's stack: 65 went auto, **73 landed in the
  verify band** and are kept with their candidate sets in
  `p3-candidates.jsonl` (21 with the product among the candidates, 52 where
  the answer is none). Embeddings: `gemini-embedding-2@768`, demo items
  re-embedded through `VectorReembedJobActor`; a 429 on the query embed is
  retried, never left to degrade to name-only ranking.
- **Baseline.** `buildMenuMatchPrompt` + `menuMatchSchema` on
  `gemini-3.5-flash-lite` (production's medium tier); accepts its
  `acceptedKey` as production does.
- **Decider.** One `choice` over the candidates' names plus none, given the
  line and its description (L24: no similarities).

| Who | Floor | Accept rate | Right accepts | Wrong-accept rate | Exact (incl. none) |
|---|---|---|---|---|---|
| today | — | 21.9% | 13/21 | 4.1% (3) | 84.9% |
| decider | 0.5 | 23.3% | 13/21 | 5.5% (4) | 83.6% |
| decider | 0.6 | 20.5% | 12/21 | 4.1% (3) | 83.6% |
| decider | 0.7 | 16.4% | 10/21 | 2.7% (2) | 82.2% |
| decider | 0.8 | 15.1% | 10/21 | 1.4% (1) | 83.6% |
| decider | 0.9 | 9.6% | 7/21 | 0.0% (0) | 80.8% |

Both miss most abbreviations (today 6/13, decider 5/13) and get every
sibling, absent and cocktail line right. Cost: decider $0.0023 for 73 lines,
today $0.029. p50: today 4.6 s; decider 2.4 s at four in flight, **157 ms
single-flight** (30 lines).

**Gate: not met** on accuracy, narrowly: no floor gives an accept rate of at
least 21.9% with a wrong-accept rate of at most 4.1% (0.6 matches the wrong
rate with one fewer right accept; 0.5 accepts as many right ones with one
more wrong). Latency met single-flight, not at four in flight.

### P5 · flavour tags from a note (`p5-flavour-tags.ts`)

- **Set.** `p5-notes.jsonl`: 66 notes written by `gemini-3.5-flash` (thinking
  LOW) in a casual register with misspellings, 10 per type from 2–4 hidden
  lexicon tags, plus 6 notes with no taste words (seed 20261207, lexicon v1
  after the lead's ruling). 64 scored (2 baseline timeouts).
- **Baseline.** Today's seam: `buildFlavourTagsPrompt` on
  `gemini-3.1-flash-lite`, then `groundFlavourTags`, then each tag mapped to
  the lexicon (a tag that maps nowhere counts wrong).
- **Decider.** One `noul` per lexicon tag in the note's type mask.

| Policy | Precision | Recall | No-taste notes given tags |
|---|---|---|---|
| today, grounded, mapped (unmapped = wrong) | 99.4% (172/173) | 98.9% | 0/6 |
| decider, p ≥ 0.5 | 95.1% (174/183) | 100% | 0/6 |
| decider, p ≥ 0.9 | 96.6% (171/177) | 98.3% | 0/6 |
| decider, p ≥ 0.5, then `mostSpecific` | **100% (174/174)** | **100%** | 0/6 |
| decider, p ≥ 0.9, then `mostSpecific` | 100% (171/171) | 98.3% | 0/6 |

Every decider false positive is a parent beside its child: "chocolate" with
"milk chocolate", "apple" with "green apple", "orange" with "orange
blossom". `mostSpecific` drops a picked tag whose words all appear in another
picked tag. Coverage: the lexicon holds 99.4% of today's 173 suggested tags
(only "roasted almond" is missing). p50: today 4.0 s, decider 264 ms (four in
flight). Cost: decider $0.037, today $0.015, set generation $0.18 (plus a
first attempt whose output was lost).

The notes name their tags in the lexicon's own words, which favours recall
for both sides; the set measures precision and the parent/child failure
more than paraphrase.

**Gate: not met by the raw floor** (96.6% < 99.4%); **met with
`mostSpecific` after the floor** (100% at recall 100%); coverage met.

### P6 · place review (`p6-place-review.ts`)

- **Set.** 76 synthetic submissions (seed 20261207): 40 real public venues
  with known categories, and 36 negatives, 6 each of spam, fictional,
  inappropriate, low-quality, duplicate-suspected and unrelated.
- **Baseline.** `buildPlaceReviewPrompt` + `PLACE_REVIEW_SCHEMA` on
  `gemini-3.1-flash-lite` (production's low tier); its `approved`.
- **Decider.** `approve` (`noul`), `category` (`choice` over the place
  categories), `problem` (`choice`).

| Policy | Accuracy | Genuine approved | Negatives approved |
|---|---|---|---|
| today | 100% | 40/40 | 0/36 |
| decider, p ≥ 0.5 | 94.7% | 40/40 | 4/36 |
| decider, p ≥ 0.7 | 98.7% | 40/40 | 1/36 |
| decider, p ≥ 0.8–0.95 | 97.4% | 39/40 | 1/36 |

The negative approved at every floor is a duplicate-suspected listing
("Delirium Café - second listing, ignore"). Category F1: decider (the
person's picks plus its choice at p ≥ 0.5) 85.5 against today's 79.5 (picks
alone 79.3). The decider names the problem right on 23 of 36 negatives (0/6
low-quality). p50: today 5.6 s; decider 2.2 s at four in flight, **198 ms
single-flight** (20 submissions). Cost: decider $0.0049 + $0.0013, today
$0.027.

**Gate: not met**: accuracy below today's at every floor, and a negative is
approved at every floor. Category F1 met.

### P8 · duplicate check (`p8-duplicate.ts`)

- **Set.** The 49 legible fixture labels, each twice (seed 20261207):
  **present** (the true item plus 1–3 siblings of the same producer: another
  vintage, expression or variety) and **absent** (siblings only). Run 1 was
  discarded: siblings could repeat the item's own style ("ÆRØ India IPA" for
  an India pale ale); run 2 excludes the item's own descriptors.
- **Baseline.** No duplicate check exists; the nearest seam's shape:
  `gemini-3.5-flash-lite` shown the photo with the menu-match rules and an
  enum of keys plus none.
- **Decider.** One `choice` over the candidates' names plus none, the photo
  at `medium`.

| Who | Top-1 when present | None when absent | At p ≥ 0.9 |
|---|---|---|---|
| decider | 95.9% (47/49) | 100% (49/49) | 66/98 answered, 100% right |
| baseline | 98.0% | 83.7% | 9 wrong |

The decider makes no wrong answer at 0.8 or above (2 at 0.5). p50: decider
356 ms (six in flight), baseline 4.0 s. Cost: decider $0.0072 per run,
baseline $0.089.

**Gate: met.**

### P10 · recipe closed fields (`p10-recipe.ts`)

- **Set.** 40 synthetic recipe texts (seed 20261207): cocktails, mocktails,
  punches and shots built from pools with a known spirit and role on every
  line, plus foods, each rendered in one of three styles; 36 scored before
  the baseline's $0.70 Vertex cap.
- **Baseline.** Today's single extraction: `buildRecipeTextPrompt` +
  `RECIPE_PHOTO_SCHEMA` on `gemini-3.5-flash` (the high tier).
- **Decider.** `recipe_type`, `category`, and `spirit_i`/`role_i` asked on
  the extraction's own ingredient lines (matched to the truth by word
  overlap).

| Field | Today | Decider |
|---|---|---|
| recipe type | 100% | 100% |
| category | 3.3% | 100% |
| spirit per line (202) | 100% | 100% |
| role per line (170) | 97.1% | 97.6% |
| all closed fields | 92.2% | **99.1%** |

Today fills `groupCategory` only with a `groupName`, which is nearly never,
hence 3.3%; without category the gain is +0.3 points. p50: extraction
12.6 s, decider 209 ms. Cost: extraction $0.78 (~$0.02 a recipe), decider
$0.0082.

**Gate: met on all closed fields (+6.9 points), carried entirely by
category**; on type, spirits and roles alone the gain (+0.3) is under 3
points.

### P7b · photo routing (`p7b-routing.ts`)

- **Set.** 190 photos: the 64 fixture label photos (LABEL) and 126 Commons
  photos (49 MENU, 30 RECIPE, 47 OTHER; 2 of the 128 curated originals are
  refused by Commons with 429 and left out).
- **Baseline.** `gemini-3.5-flash-lite` with an enum schema for the kind and
  the item type, plus its confidence.
- **Decider.** `kind` (`choice` LABEL/MENU/RECIPE/OTHER) and `item_type`
  (`choice` over the types plus NONE), images at `low`.

| Floor | Answered | Right of answered | Wrong at or above |
|---|---|---|---|
| argmax | 190/190 | 92.1% | 15 |
| 0.7 | 181/190 | 94.5% | 10 |
| 0.8 | 169/190 | 96.4% | 6 |
| 0.9 | 155/190 | **97.4%** | **4** |
| 0.95 | 133/190 | 98.5% | 2 |

Nearly every miss is a fixture label called OTHER (12/64; the baseline
misses 9 the same way, at 0.90–0.95): many fixture photos show a bottle with
no readable label, which the set counts as LABEL. MENU 48/49, RECIPE 28/30,
OTHER 47/47. Item type on labels: decider 95.3%, baseline 85.9%. Baseline
argmax 94.2%, with 11 wrong at 0.9 or above. p50: decider 2.8 s at four in
flight, baseline 5.0 s. Cost: decider $0.0115, baseline $0.091.

**Gate: not met**: 97.4% right at 0.9 meets the first half, but 4 misses sit
above the floor (labels x_c003, x_t008 and x_w042 called OTHER at
0.94–0.96, and recipe_014 at 0.96); 0.95 still leaves 2.

### P11 · flavour profiles (`p11-flavour-profile.ts`)

- **Set.** The 58 demo catalogue items (`demo-seed-data.ts`; beers carry
  their IBU) plus 12 fictional items, each asked twice (seed 20261207),
  lexicon v1 after the lead's ruling.
- **Decider.** One `score` per axis of the item's type, five levels; the
  level is the argmax, null when its probability is below the floor. No
  baseline: the coherence checks of L12 are the measure. `--from` rescores a
  stored run at other floors with no calls.

| Check (L12) | floor 0.5 (L12's rule) | floor 0.4 | floor 0.3 |
|---|---|---|---|
| 1. stouts > lagers (roast), IPAs > wheat (bitterness), Islay > bourbon (smoke), dark > light roast | **fails**: lagers and bourbon all null | passes, all four | passes |
| 2. bitterness vs IBU (Spearman) | ρ 1.00 over 4 beers (17 null) | **ρ 0.92 over 18 beers** | ρ 0.91 over 21 |
| 3. repeat agreement | 100% of 370 | 100% | 100% |
| 4. fictional items null | 96.1% of 76 axes | **89.5%** | 19.7%: fails |
| real items null | 70.3% | 22.7% | 0.3% |

Cost $0.0104 for 140 profiles; p50 169 ms.

**Gate: not met at L12's 0.5 null floor** (check 1 cannot be computed: the
low end of each pair is all null). **All four checks pass at a 0.4 floor**;
0.3 fails check 4. On a five-level scale the top level rarely holds half the
probability for a real item.

### P11 · tea (`p11-tea.ts`, teaprobe)

The question: can tea's mean blank axes fall under 3 of 7 at the unchanged
0.4 null floor, with the L12 checks still passing? **Yes, by wording alone**
(variant `tea1`), though with a thin margin.

- **Why the backfill read 5.10 of 7.** Of the 449 teas in the lead's stack
  database, **439 are e2e fixtures** (`E2 Jasmine mx2d…`, `pwmx2dajpd ranked a`):
  invented names with nothing to know them by, which check 4 *wants* blank.
  Only 5 are real teas (Dragonwell, Yame Sencha, Castleton Darjeeling, Anxi
  Tieguanyin, Yunnan Sheng Pu-erh), and those averaged 4.4 blank in the
  backfill. The 5.10 mostly measures the test data, not tea.
- **Set.** `fixtures/p11-tea-set.jsonl`: 60 real teas, 10 each of green, black,
  oolong, white, pu-erh and herbal, including the 5 real ones from the
  database (the rest of the database had nothing usable). Each row carries
  name, category, country and region and no description, as the real
  catalogue teas have none; the input is `embeddingTextFor` over that row,
  exactly the text the actor sends. Plus 10 invented names with no details.
  Every real tea called twice, invented teas once. No photo: none of the real
  teas has one, so the image-free variant (3) is what was measured throughout.
- **Variants.** `v1` is lexicon v1 as the actor asks it. `tea1` keeps the axis
  ids and five levels and the v1 question frame, and rewords each axis and its
  levels in a tea drinker's words. `tea2` (tea words plus the tea's kind and
  origin stated in the question) and `frame` (its control) were written but
  not run: the brief stops at the first variant that meets the goal.

| Variant | Mean blank of 7 | strength | bitterness | sweetness | floral | grassy | earthy | roast | 1. direction (4) | 3. repeat | 4. invented blank | $ |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| v1 | 3.32 | 30.0% | 28.3% | 51.7% | 56.7% | 53.3% | 80.0% | 31.7% | 4/4 | 100% of 420 | 88.6% of 70 | 0.0101 |
| **tea1** | **2.53** | 13.3% | 30.0% | 35.0% | 55.0% | 46.7% | 56.7% | 16.7% | 4/4 | 100% of 420 | 94.3% of 70 | 0.0119 |

Check 2 (bitterness vs IBU) has no tea analogue and is skipped. Direction
under `tea1`: green grassy 3.50 vs black 0.00; roasted oolongs and hojicha
roast 3.25 vs green 0.29; pu-erh earthy 4.00 vs green 0.00; black strength 2.89
vs white 0.78. By category, `tea1` leaves green 2.30, black 2.70, oolong 2.50,
white 2.40, pu-erh 3.20 and herbal 2.10 blank.

**Caveat: the margin is thin.** The decider spreads a five-level score over
neighbouring levels, so answered axes sit just over the floor: under `tea1`,
103 of 268 answered axes have p in [0.40, 0.45). A floor of 0.45 would leave
4.25 blank (v1 4.68). Floral and earthy stay blank on over half the teas, and
Dragonwell's grassy is still blank (p 0.37). The gain is real (3.32 → 2.53,
every check still passing) but a small shift in the model's calibration could
undo it.

Proposed tea axis block for a lexicon v2 (ids, order and level count as v1):

```ts
TEA: [
  axis("strength", "Strength and body of the brewed cup", [
    "Very light and delicate", "Light", "Medium-bodied", "Full and brisk", "Very strong and malty",
  ]),
  axis("bitterness", "Bitterness and astringency (the drying grip on the tongue)", [
    "Smooth, no bitterness or astringency", "Slightly brisk", "Noticeably brisk or astringent",
    "Bitter and astringent", "Very bitter and mouth-drying",
  ]),
  axis("sweetness", "Natural sweetness in the cup (honey, fruit, sweet aftertaste)", [
    "Not sweet", "A faint sweetness", "Gently sweet", "Sweet", "Very sweet",
  ]),
  axis("floral", "Floral or fragrant aroma (orchid, jasmine, muscatel, blossom)", [
    "No floral aroma", "A faint floral note", "Some floral fragrance", "Clearly floral", "Intensely perfumed",
  ]),
  axis("grassy", "Fresh green, vegetal taste (cut grass, spinach, seaweed, steamed greens)", [
    "Not vegetal at all", "A hint of fresh green", "Somewhat vegetal", "Clearly grassy and vegetal",
    "Intensely grassy, like seaweed or spinach",
  ]),
  axis("earthy", "Earthy, woody or aged character (forest floor, damp wood, leather, mushroom)", [
    "Not earthy", "A hint of wood or earth", "Somewhat earthy or woody", "Clearly earthy",
    "Deeply earthy, like forest floor",
  ]),
  axis("roast", "Roasted, toasty or smoky character from firing (charcoal, toasted grain, smoke)", [
    "Fresh, not roasted", "A light toastiness", "Toasty", "Clearly roasted", "Heavily roasted or smoky",
  ]),
],
```

The actor's question frame (`flavourQuestions`) is unchanged: it renders
`${label} of this tea, as it usually tastes. …`. These labels are phrases
rather than single words, so the UI's axis names would need their own short
label (for example the v1 words) if the lexicon's `label` doubles as the
display name. Run cost for the probe: $0.0220.

## 2026-12-15: `gemini-decision-2` against `gemini-decision-1`

Launch day. Every decision probe was run on both models the same afternoon, decision calls only (no
Vertex baselines; p10's extraction has no `--no-baseline` and ran anyway, $1.74). Decision spend
was about $0.12 for both models together. Pick the model with `DECISION_MODEL=gemini-decision-2 bun …`.
Google's migration guide says decision-2 is **not a drop-in swap for thresholds**: noul now spans
the full [0, 1] range instead of [0.01, 0.99], and score confidence is "spread-aware".

| Probe (production floor) | decision-1 | decision-2 |
|---|---|---|
| item type from photo (`TYPE_FLOOR` 0.9) | 64/64 | 64/64 |
| scan router, kind (`ROUTER_FLOOR` 0.9) | 61% answered, 92.3% right, 3 wrong | 73% answered, 95.7% right, 2 wrong |
| label closed fields, hybrid (`FIELD_FLOOR` 0.5) | 88.9% right, 0.9% wrong, 3.7% omitted | 84.3% right, 0% wrong, 14.8% omitted |
| Suggest details (0.7) | 74% right, 1% wrong | 74% right, 0% wrong |
| duplicate check, at 0.9 | 64/98 answered, 100% right | 89/98 answered, 100% right |
| recipe closed fields | 99.1% | 99.4% |
| flavour profile (`FLAVOUR_NULL_FLOOR` 0.4) | check 1 fails (2 group means null); real items 70% null | all four checks pass; real items 28% null; fictional still 97% null |
| tea profile (0.4) | passes; invented teas 98.6% blank | **fails**: invented teas 72.9% blank |
| photo p50 (type / router / duplicate) | 332 / 221 / 360 ms | 659 / 467 / 640 ms |

Read: decision-2 is more decisive where it is right (duplicates, router, flavour profiles) and more
willing to abstain on label fields; it answers invented teas it should leave blank at the current
0.4 null floor, so that floor needs re-tuning before a swap. Photo latency was about double on
launch day, against Google's "120–170 ms" claim; measure again before trusting it. p3 (menu match),
p5 (flavour tags) and p6 (place review) produced no rows on either model: p3 and p5 need their
`--record` / `--generate` sets rebuilt, and p5's yes/no questions now fail the provider's "noul
needs criteria" check. `decision-bakeoff.ts` had failed since the provider started refusing
camelCase question keys; its keys are now snake_case (`questionKey`).

### Re-tune for the swap (same day)

Floors swept offline over the rows above (`--from`, no calls):

| Floor | Decision-2 evidence | Now |
|---|---|---|
| `FLAVOUR_NULL_FLOOR` | 0.4: invented teas 72.9% blank, fictional drinks 80.3%. 0.5: every check passes for drinks and tea, invented 97% blank, real items 28% null. 0.55 and up: the direction checks lose their data | **0.4 → 0.5** |
| `FIELD_FLOOR` (labels, Suggest details) | the extra omissions are `NOT_DETERMINABLE` choices, not probabilities under the floor: omitted is 14.8% at every τ | 0.5 (kept) |
| `TYPE_FLOOR`, `ROUTER_FLOOR` | type 64/64 at 0.9; router at 0.9 answers 73% with 2 wrong, 0.95 the same 2 wrong on fewer | 0.9 (kept) |
| `DUPLICATE_SURE` | 0.9: 89 of 98 answered, none wrong | 0.9 (kept) |
| `RECIPE_FIELD_FLOOR`, `FLAVOUR_TAG_FLOOR`, menu match, place review | recipe 99.4% at 0.5. p3, p5 and p6 could not run: they score only rows the Vertex baseline also answered, and the project hit its Vertex spend cap mid-run | 0.5 (kept); re-run when Vertex is back |

`p5-flavour-tags.ts` now asks production's own `flavourTagQuestion` (its copy had
no criteria, which the provider refuses).

**"Will I like this?" again** (`decision-taste.ts --no-llm`, the owner's 192 rated
items exported read-only today, five folds):

| Policy | Mean abs error | Spearman | Pairs in order |
|---|---|---|---|
| mean of the same style | 0.71 | 0.28 | 62.8% |
| decision-1 | 0.73 | 0.38 | 64.0% |
| decision-2 | **0.67** | **0.44** | **67.7%** |

Decision-2 is the first policy clearly ahead of the style average (+5 points of pairs
in order), which reopens menu "for you" ranking, left out on decision-1's 64%.
