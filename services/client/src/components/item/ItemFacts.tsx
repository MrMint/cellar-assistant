import type { ReactNode } from "react";
import { ChevronRight, Edit, ICON_STROKE } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { BreakWords } from "@/components/app/label-plate/break-words";
import { cn } from "@/lib/utils";
import type { Fact } from "./item-page-model";

/** The maker's two-letter mark ("Ridge Vineyards" → "RV"). */
export const makerMark = (name: string): string =>
  name
    .split(/\s+/)
    .filter((word) => {
      const c = word.charAt(0);
      return c.toLowerCase() !== c.toUpperCase();
    })
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("") || name.trim().charAt(0).toUpperCase();

/**
 * ITM-10, Cellars-Pour / Cellars-Bottles `page-more`: the "About" panel —
 * what the item is as a two-column grid of labelled facts (`itemFacts`, all
 * six types), then the Maker row (its mark, name and "Maker", to the maker's
 * page) and, for whoever may edit it, "Edit details". Tea's two free-text
 * notes follow the facts; the description is drawn here only while the page
 * still passes it (the board sets it under the title). Nothing unrecorded
 * becomes a row; with nothing at all the panel is not drawn.
 */
export function ItemFacts({
  facts,
  description,
  flavorProfile,
  ingredients,
  maker = null,
  editHref = null,
  wide = false,
}: {
  facts: readonly Fact[];
  description?: string | null;
  flavorProfile: string | null;
  ingredients: string | null;
  /** The shown maker (`shownItemBrand`) and its page. */
  maker?: { name: string; href: string } | null;
  /** "Edit details": only for a viewer who may edit the item. */
  editHref?: string | null;
  /**
   * The page, not the pane: from `md` the board's facts card (Cellars-desktop
   * `item`, H5C-item-3) — five columns, fewer in a narrow window (R-531), Maker the first fact, no heading
   * drawn, and no Maker / Edit details rows (the maker link sits under the
   * title, Edit details in More).
   */
  wide?: boolean;
}) {
  const notes = [
    { label: "Flavor Profile", text: flavorProfile },
    { label: "Ingredients", text: ingredients },
  ].filter((note): note is { label: string; text: string } => !!note.text);
  const rows = maker !== null || editHref !== null;
  if (facts.length === 0 && !description && notes.length === 0 && !rows)
    return null;

  // From `md` the page draws neither the rows nor the heading: with nothing
  // else recorded that leaves an empty card.
  const onlyRows =
    facts.length === 0 && maker === null && !description && notes.length === 0;

  return (
    <section
      id="details"
      aria-labelledby="about-label"
      data-testid="item-facts"
      className={cn(
        "flex flex-col gap-3 rounded-lg border border-edge bg-card p-4",
        wide && onlyRows && "md:hidden",
      )}
    >
      <h2
        id="about-label"
        className={cn("t-quote font-light text-ink", wide && "md:sr-only")}
      >
        About
      </h2>
      {(facts.length > 0 || (wide && maker !== null)) && (
        <dl
          className={cn(
            "grid grid-cols-2 gap-x-3 gap-y-4",
            wide &&
              "md:grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] md:gap-y-3",
          )}
        >
          {wide && maker !== null && (
            <div
              data-slot="fact-maker"
              className="hidden min-w-0 flex-col gap-0.5 md:flex"
            >
              <dt className="t-micro text-ink-2">Maker</dt>
              <dd className="t-body break-words text-ink">
                <BreakWords text={maker.name} />
              </dd>
            </div>
          )}
          {facts.map((fact) => (
            <div key={fact.label} className="flex min-w-0 flex-col gap-0.5">
              <dt className="t-micro text-ink-2">{fact.label}</dt>
              <dd className="t-body tabular break-words text-ink">
                <BreakWords text={fact.value} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {notes.map((note) => (
        <div key={note.label} className="flex flex-col gap-0.5">
          <h3 className="t-micro text-ink-2">{note.label}</h3>
          <p className="t-body text-ink">{note.text}</p>
        </div>
      ))}
      {description && <p className="t-body text-ink-2">{description}</p>}
      {rows && (
        <div
          className={cn(
            "-mx-4 -mb-4 flex flex-col border-rule border-t",
            wide && "md:hidden",
          )}
        >
          {maker !== null && (
            <AboutRow
              href={maker.href}
              label={`${maker.name}, maker`}
              lead={<span className="t-head">{makerMark(maker.name)}</span>}
              title={maker.name}
              sub="Maker"
            />
          )}
          {editHref !== null && (
            <AboutRow
              href={editHref}
              lead={<Edit strokeWidth={ICON_STROKE} className="size-5" />}
              title="Edit details"
            />
          )}
        </div>
      )}
    </section>
  );
}

function AboutRow({
  href,
  label,
  lead,
  title,
  sub,
}: {
  href: string;
  label?: string;
  lead: ReactNode;
  title: string;
  sub?: string;
}) {
  return (
    <Link
      href={href}
      underline="none"
      aria-label={label}
      className="flex min-h-15 items-center gap-3 px-4 py-2 text-ink outline-none not-first:border-rule not-first:border-t focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:-outline-offset-2 active:bg-raised"
    >
      <span
        aria-hidden
        className="flex size-10 shrink-0 items-center justify-center rounded-md bg-raised text-ink-2"
      >
        {lead}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        <span className="t-body truncate">{title}</span>
        {sub !== undefined && (
          <span className="t-cap truncate text-ink-2">{sub}</span>
        )}
      </span>
      <ChevronRight
        aria-hidden
        strokeWidth={ICON_STROKE}
        className="size-5 shrink-0 text-glyph"
      />
    </Link>
  );
}
