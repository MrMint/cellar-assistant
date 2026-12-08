# Decision model plan (draft, 2026-12-07)

A plan for moving every **closed-set** AI question in the app onto a decision
model (Google's `gemini-decision-1`), and for the features its price and speed
make possible. A decision model answers yes/no, one-of-N and score questions
with probabilities; it never writes text. Anything that has to produce a
string (a name, a description, a menu's items) stays on the generative seams.

Status: **probing**. Nothing here is built. Each feature below ships only if
its probe beats what runs today, measured the way `src/eval/models/` measures.

## What we know (measured)

Every probe is in `services/actors/src/eval/models/README.md`.

| Probe | Today | Decision 1 | Verdict |
|---|---|---|---|
| Label read, closed-vocabulary fields (108 fields, 49 labels) | three-read vote: 0.9% wrong-but-sure, 8.3% blank, 0.53¢ | `choice` per field: 0.9% wrong-but-sure at a 0.5 floor, 0% at 0.7; 3.7% blank; +0.03¢ | **better** |
| Label read, free fields (brand, region, vintage, ABV) | vote: 4.7% wrong-but-sure | yes/no "is this right?" never caught a wrong value | **does not work** |
| Label read, "is the label readable?" | read refuses 12 of 15 unreadable | passed 10 of 15 | **worse** |
| Label read with Decision 1's choices in the prompt | vote: 2.6% wrong-but-sure | 2.6%; fields right +1 point (noise) | **no gain** |
| Suggest details from name + brand (49 items) | Flash-Lite: 64% right, 5% wrong, 0.18¢, p50 9.9 s | `choice` per field: 81% right, 2% wrong, 0.02¢, p50 0.21 s | **much better** |
| Item type from a photo (64 photos) | the person picks it | 64/64, also on the 15 unreadable; 0.004¢, p50 0.27 s | **solved** |
| "Will I like this?" (owner's 192 ratings, 5 folds) | style average: 63% of pairs in order | 64% of pairs, Spearman 0.37 (Flash-Lite the same) | **marginal** |

The pattern: **asked to choose, it is accurate and its confidence means
something; asked to judge another model's text, it is not.** So the plan uses
it only to choose.

Price: $0.10 per million input tokens, nothing for output. A text question
costs about 0.02¢; a photo at `medium` about 0.03¢. Up to 1,000 questions share
one input in one call.

## Constraints

- **Not on Vertex.** As of 2026-12-07 it is on the Gemini Developer API only
  (`v1beta`); Vertex answers 404. Production would need an AI Studio key
  (`GEMINI_API_KEY`) beside the Vertex service account, on the paid tier (the
  free tier's data is used for training). The billing account is on AI
  Studio Prepay: calls fail with 402 at a $0 balance even while GCP credits
  remain, so auto-reload or an alert has to be part of the deploy.
- **No local model.** D25 asks for provider parity. Options: (a) a local
  `Decider` that asks the local LLM for a constrained choice and reads the
  probabilities from token logprobs (llama-server and recent Ollama expose
  them); (b) decision features error when no decider is configured, as the AI
  features already do with `AI_PROVIDER` unset.
- **Metering.** Every call goes through the budget actor like `generateContent`
  does today, so the per-user AI budget covers it.

## Phase 0: probes (cheap, before any build)

Each probe is a script in `src/eval/models/` with a ground truth and a
baseline. Ones marked *prod data* need a read-only export of production rows
(the owner's own, or with other people's anonymised); nothing is written.

| # | Feature | Ground truth | Data |
|---|---|---|---|
| P1 | Suggest details | hand-read labels | fixtures — **done, better** |
| P2 | Label read closed-vocabulary fields | hand-read labels | fixtures — **done, better** |
| P2b | Label read hinted with P2's choices | hand-read labels | fixtures — **done, no gain** |
| P4 | "Will I like this?" | k-fold on the owner's own ratings | prod, owner's rows — **done, marginal** |
| P7a | Item type from a photo | the fixture's own type | fixtures — **done, solved** |
| P9 | Label read on real onboardings | the 314 onboardings' `raw_defaults` against what the owner saved | prod, owner's rows + their label photos |
| P3 | Menu match verifier (0.4–0.9 band) | `item_match_suggestions.accepted` / `rejected` | prod — **owner has none**; needs others' rows |
| P5 | Flavour tags from a check-in note | the chips people actually tapped | prod — **owner has no notes** |
| P6 | Place review (approve, categories) | places' final status and categories | prod — owner's 30 are all approved, no negatives |
| P7b | Photo routing (label, menu, recipe, other) | the scan's own kind | needs menu and recipe photos |
| P8 | "Is this the same bottle?" at onboarding | known duplicate brands and items | prod, no labelled duplicates yet |

The owner's own rows have no menu scans, no check-in notes and no rejected
places, so P3, P5 and P6 need other people's rows (anonymised) or new data.

## Phase 1: platform

1. A `Decider` seam beside `generateContent` in `services/actors/src/lib/ai/`:
   typed questions in, typed answers with probabilities out, metered,
   cancellable, with the same "no provider means an error, not a default"
   rule the other seams follow.
2. A Gemini Developer API provider for it, keyed by `GEMINI_API_KEY`, ready
   to move to Vertex when the model lands there.
3. The local decider (option a above) or an explicit decision to skip parity.
4. `src/eval/models/decisions.ts` becomes a thin wrapper over the real seam,
   so evals and production send identical requests.

## Phase 2: existing features onto the decision model

Each one gated by its probe.

- **Suggest details** (`providerItemSuggestions`) → one `choice` per field.
  P1 says yes.
- **Label read** (`providerItemDefaults`) → closed-vocabulary fields from one
  decision call; the vote stays for free fields. P2 says yes. The readable /
  refused verdict stays with the generative read.
- **Menu match verifier** → one `choice` over the candidates plus "none".
- **Place review** → `noul` for approve, `noul` per category.
- **Flavour tags** → one `noul` per tag in a fixed tag vocabulary (if P5
  shows the vocabulary covers what people tap).

## Phase 3: new features

- **"What should I order?"** on a scanned menu: the person's ratings as
  context, one `score` per menu line, about 0.3 s for a whole menu. Shown as
  a ranking, never as an action. P4 says the ranking is only a little better
  than "your average for that style" (64% of pairs in order against 63%), so
  it is worth building only as a cheap sort with the style average beside it,
  or after a richer probe: more varied ratings, and flavour profiles (below)
  in the context.
- **Type picked for you at onboarding** (P7a): one `choice` on the photo
  names the item type before the label read, so the right prompt and schema
  go to Vertex and the type step becomes a confirmation. The person can still
  change it; a low-confidence answer leaves the choice to them.
- **One scan button**: the same idea one level up — one `choice` routes a
  photo (label, menu, recipe, nothing) before any expensive extraction call.
  Needs menu and recipe photos to probe (P7b).
- **Flavour profile for the whole catalog**: a `score` per flavour axis per
  item, backfilled once and on create, feeding Taste Profile's radar,
  archetype and friend agreement.
- **"Will I like this?"** on any item page, from the same model as the menu
  ranking. On P4's numbers it is not yet good enough to show as a
  prediction.
- **Duplicate check at onboarding**: "is this the same bottle as X?" against
  near matches, offered, never merged on its own.

## Open decisions for the owner

1. Ship on the AI Studio key now, or wait for Vertex.
2. Read-only production data for probes P3–P8, and whether that is the
   owner's rows only.
3. Local parity: build the logprob decider, or let decision features error
   locally.
4. Build shape: one multi-agent build for phases 1–3, or phase 1 + 2 first.
