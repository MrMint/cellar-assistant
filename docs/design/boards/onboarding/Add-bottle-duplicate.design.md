# Add-bottle-duplicate · design note (decisions, part 1 · 2026-12-07, revised after the critic round)

The duplicate check (plan G) on the camera, drawn on Capture-Scan's base: the four-way control with
Auto, the same strip, the same Photos sheet. Candidates are ordered by how likely each is the same
item. Likelihood is shown by order and one confidence word (Sure · Likely · Check this), never a
number (`FIELD_CONFIDENCES`).

## The three outcomes

| Read | What the person sees |
|---|---|
| Exactly matches a catalogue item | **Lands** (RA-2): `Added`, `+1` if already held (`2 bottles now`), with Undo. Capture-Scan's burst draws it (Norton Reserva Malbec). Not asked. |
| Not exact, one look-alike at p ≥ 0.9 | **Is this it?** with that one item, beside what the label says. |
| Several look-alikes | **Which one?**, in order of likelihood; the first carries `Likely` when it is. |
| None | Capture-Camera's `add-new` (`New` · `Add new`). Not redrawn here. |

The near match is drawn on a bottle that does not land elsewhere: **Grão Vasco Dão**. The label
reads **2010**; the catalogue row, held once in Home Cellar, is the **2012**. The two years are
bold on both lines so the difference is the first thing read.

## What is primary

In `is-this-sheet`, `Add the 2010`: adds a bottle of what the label says, as the 2010 vintage of the
item already known. It never adds the 2012. Nothing is added without that tap.

## States

| State | Shows |
|---|---|
| `is-this` | A burst on Capture-Scan (Label lit by the router). The strip's lead is the candidate's photo with the line `Is this it?` · `Grão Vasco Dão` and an outlined `Finish`; the whole line opens the sheet. The rail below; `3 to finish`. |
| `is-this-sheet` | The read (photo, `2010 · Red wine · Grão Vasco`, `✦ Read from the label`), then a full-width card for the candidate (`Grão Vasco Dão`, `2012 · Red wine`, `1 bottle in Home Cellar`), then the direction's one row: `Not this` · `Edit` · `Add the 2010`. `Finish later` below. |
| `which-one` | A Corralejo read: four tequilas in order, `✦ Likely` on the first. Two have no photo and show the kind glyph. Names wrap to two lines. Each row is one button. Footer `Finish later` · `None of these`. |

Empty, loading and error are Capture-Scan's and Capture-Camera's.

## Doors

- Strip line or `Finish` → `is-this-sheet`.
- `Add the 2010` → adds the 2010 bottle; the row becomes `Added` with Undo.
- `Edit` → the draft with every field, filled from this read (Add-bottle board).
- `Not this` → the read becomes New (Capture-Camera's `add-new`).
- A which-one row → adds that item (`Add`, or `Add one more` when held).
- `None of these` → the draft sheet (Add-bottle board).
- `Finish later` → closes; the photo stays in To finish.

## Accessibility

| Element | Name |
|---|---|
| Strip line | `Finish: is this Grão Vasco Dão?` |
| Primary | `Add the 2010` (`Yes: add the 2010 Grão Vasco Dão`) |
| First which-one row | `Add: Corralejo Reposado, likely` |
| No-photo row | The glyph is `aria-hidden`; the row's name carries it. |

Every trailing action has a 44 × 44 hit area; which-one rows are whole-row buttons.

## What I rejected

- **A percentage or a bar per candidate.** The plan forbids a number. Order says it.
- **A grade word on every row.** One word on the first row is enough.
- **Asking on an exact match.** RA-2: an exact read lands, with Undo.
- **Opening the sheet by itself.** The strip offers it; the burst goes on.
- **Two Add buttons for yes and no.** One row (Accept / Edit / Not this), as everywhere.

## Rules sibling boards keep

- `Is this it?` is a status word beside `Which one?` and `What is it?`.
- `?` on a thumb means the router could not tell; a near match shows the candidate's own photo.
