# Add-bottle-duplicate · design note (decisions, part 1 · 2026-12-07)

The duplicate check (plan G) on the camera. It extends the which-one sheet that Capture-Camera's
`sure` and `add-new` draw. Candidates are ordered by how likely each is the same item. Likelihood
is shown by order and one word, never a number (`FIELD_CONFIDENCES`).

## The three outcomes

| Candidates | What the person sees |
|---|---|
| Exactly one at p ≥ 0.9 | **The sure path:** `Is this it?` with that one item. Offered, never merged (L6). |
| Several | **Which one?**, the look-alikes in order of likelihood; the first carries `Most likely` when it is. |
| None at p ≥ 0.9 | No candidates: Capture-Camera's `add-new` (`New` · `Add new`). Not redrawn here. |

## What is primary

On the sure path, the strip's button `Add one more` (or `Add` when none is held). One tap adds a
bottle of the item the person already has. Nothing is added without that tap.

## States

| State | Shows |
|---|---|
| `is-this` | The burst Capture-Camera draws; its newest photo is a near match of Norton Reserva Malbec. Strip: the name, `Is this it? · 1 bottle in Home Cellar`, `Add one more`. |
| `is-this-sheet` | The sheet from the strip: `Is this it?`, the photo, the one candidate with `Add one more`. Footer `Finish later` · `Add new`. |
| `which-one` | A Corralejo Reposado read: four tequilas in order, `Most likely` on the first. Two have no photo and show the kind glyph. Footer `Finish later` · `None of these`. |

Empty, loading and error are Capture-Camera's (`add`, a reading thumb, `bad-photo`).

## Doors

- Strip `Add one more` → adds one bottle of that item; the strip says `Added` with `Undo`.
- Strip line or thumb → `is-this-sheet`.
- Sheet row `Add` / `Add one more` → adds that item.
- `Add new` → adds the read as a new item (Capture-Camera's `add-new`).
- `None of these` → the draft sheet (Add-bottle board).
- `Finish later` → closes; the photo stays in To finish.

## Accessibility

| Element | Name |
|---|---|
| Strip action | `Add one more: Norton Reserva Malbec` |
| First which-one row | `Add: Corralejo Reposado, most likely` |
| No-photo row | The glyph is `aria-hidden`; the row's name carries it. |

## What I rejected

- **A percentage or a bar per candidate.** The plan forbids a number. Order says it.
- **A grade word on every row** (`Likely`, `Maybe`). Three grades are three judgements for the
  person. One word on the first row is enough.
- **Merging on the sure path.** L6: nothing merges without the person.
- **Opening the sheet by itself on a sure match.** The strip offers it; the burst goes on.

## Rules sibling boards keep

- `Is this it?` is a status word beside `Which one?` and `What is it?`.
- A To finish row for `Is this it?` is not drawn (flagged).
