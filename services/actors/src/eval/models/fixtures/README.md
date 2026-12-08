# Stored probe answers

Fixture-derived outputs of the 2026-12-07 probes, kept so a replay can score an
implementation without a key. Every row's `key` is a fixture corpus photo
(`scripts/fixtures/corpus`); no production data is in this directory.

| File | Written by | What it holds |
|---|---|---|
| `decision-bakeoff-answers.jsonl` | `decision-bakeoff.ts --resolution medium` | `gemini-decision-1`'s answers per label photo (64) |
| `decision-bakeoff-reads.jsonl` | `label-bakeoff.ts --variant prod` | the generative reads those answers are scored beside (`--reads`) |
| `decision-suggestions.jsonl` | `decision-suggestions.ts` + `suggestions-bakeoff.ts --variant prod` | "Suggest details" by the decider (per floor) and by Flash-Lite (49 items) |

Score with `bun src/eval/models/decision-score.ts fixtures/decision-bakeoff-answers.jsonl --reads fixtures/decision-bakeoff-reads.jsonl`
and `bun src/eval/models/score.ts --fields-only fixtures/decision-suggestions.jsonl`.
