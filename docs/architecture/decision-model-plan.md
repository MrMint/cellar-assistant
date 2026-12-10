# Decision model plan

This was the draft plan (2026-12-07) for moving the app's closed-set AI questions onto Google's
`gemini-decision-1`. It was built by the "decisions" build, PR #<PR> (the lead adds the number),
and the draft is replaced by this pointer (decisions plan L3).

Where the build's facts live now:

- **What was measured, and each gate's numbers:** `services/actors/src/eval/models/README.md`,
  from "2026-12-07: `gemini-decision-1` on the label read" through "wave-2 gate probes".
- **Which seam asks the decider, and what happens without the key:** the seam table in
  `services/actors/README.md`.
- **Running it:** `GOOGLE_AI_API_KEY` in `docs/architecture/deploy-loki.md` (production, the 402
  alert) and `docs/architecture/local-dev-stacks.md` (local, the fixture decider);
  `bun run dev:doctor` prints the decider's state.

What shipped, in one line each:

- On the decider with the key set: label reads' item type and closed fields, Suggest details'
  closed fields, recipe photos' closed fields, flavour tags, the duplicate check's rerank, photo
  routing, and flavour profiles.
- Not shipped, because their gates failed (L47): menu-match verification (P3) and place review
  (P6). Both stay generative; `decision/menu-match.ts` and `decision/place-review.ts` say why.
