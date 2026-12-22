import type { ReactNode } from "react";
import { EmptyState } from "@/components/app/EmptyState";
import {
  Add,
  ChevronRight,
  CloudOff,
  ErrorIcon,
  ICON_STROKE,
  Place,
  Search,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { PersonRow } from "@/components/app/parts/PersonRow";
import { placeGlyph } from "@/components/map/core/place-glyph";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/lib/utils";
import { RetrySearchButton } from "./RetrySearchButton";
import { RecentOnOpen } from "./SearchRecents";
import {
  addBarcodeHref,
  MISTYPED_WORDS,
  mistypedBarcode,
  typedBarcode,
} from "./search-navigation";
import { lookOrder } from "./search-quick-look";
import { PersonResultRow } from "./sections/PersonAction";
import { ResultRow } from "./sections/ResultRow";
import { ScopeRail } from "./sections/ScopeRail";
import { SearchQuickLook } from "./sections/SearchQuickLook";
import {
  allResultsHref,
  mapSearchHref,
  SECTION_LABELS,
  SECTION_PREVIEW_SIZE,
  type SearchKind,
  type SearchRow,
  type SectionModel,
  seeAllHref,
  totalLabel,
} from "./universal-search";

/**
 * A place row's kind glyph, as the map list draws it (F-184), from the
 * place's own category. Without one it falls to the plain pin.
 */
export function searchPlaceGlyph(row: Pick<SearchRow, "placeCategory">) {
  if (row.placeCategory == null || row.placeCategory === "") return Place;
  return placeGlyph({ primary_category: row.placeCategory, categories: [] });
}

function PersonResult({ row }: { row: SearchRow }) {
  if (row.person !== undefined) {
    return (
      <PersonResultRow
        userId={row.person.userId}
        name={row.person.name}
        avatarUrl={row.thumb.kind === "avatar" ? row.thumb.url : null}
        relation={row.person.relation}
        requestId={row.person.requestId}
      />
    );
  }
  return (
    <PersonRow
      name={
        row.href === undefined ? (
          row.title
        ) : (
          <Link href={row.href} overlay underline="none" className="text-ink">
            {row.title}
          </Link>
        )
      }
      displayName={row.title}
      avatarUrl={row.thumb.kind === "avatar" ? row.thumb.url : null}
      status={row.description}
      chevron={row.href !== undefined}
    />
  );
}

function Row({
  section,
  row,
  className,
}: {
  section: SearchKind;
  row: SearchRow;
  className?: string;
}) {
  return (
    <li className={cn("list-none", className)}>
      {section === "people" ? (
        <div className="border-rule px-3 py-1 in-[li+li]:border-t">
          <PersonResult row={row} />
        </div>
      ) : (
        <RecentOnOpen section={section} row={row}>
          <ResultRow row={row} />
        </RecentOnOpen>
      )}
    </li>
  );
}

/**
 * The rows of one kind in one grouped card (HOM-42, RA-17 (1)): no outline
 * (a container, not a control), the rules between rows inset to the text.
 */
function RowCard({
  section,
  children,
}: {
  section: SearchKind;
  children: ReactNode;
}) {
  return (
    <ul
      data-search-section={section}
      className="m-0 flex list-none flex-col overflow-hidden rounded-md bg-card p-0"
    >
      {children}
    </ul>
  );
}

/** "Items 5" … See all (Shell-Home "Search results"). */
function SectionHeader({
  model,
  id,
  action,
}: {
  model: SectionModel;
  id: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-h-11 items-center gap-2">
      <h2
        id={id}
        className="t-quote m-0 flex min-w-0 items-baseline gap-2 font-light text-ink"
      >
        {model.label}
        <span className="t-cap tabular text-ink-2">{totalLabel(model)}</span>
        {model.context !== undefined && (
          <span className="t-cap truncate text-ink-2">{model.context}</span>
        )}
      </h2>
      {action !== undefined && <span className="ml-auto">{action}</span>}
    </div>
  );
}

// DESK-38: See all as Cellars draws it: ink words and a chevron, in the 3:1
// outline every worded control keeps (F-183).
const SEE_ALL_LINK =
  "t-head flex min-h-11 min-w-11 shrink-0 items-center gap-1 rounded-md border border-edge-2 pr-2 pl-3 text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:opacity-60";

const QUIET_LINK =
  // FR-1 / F-183: a worded control keeps a 3:1 edge-2 outline.
  "t-head relative inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-edge-2 px-2.5 text-act-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink";

/**
 * One section: its first three rows at every width (Home-desktop `search`
 * draws one column, not a grid; DSA-30), and See all.
 */
function PreviewSection({
  model,
  query,
  index,
}: {
  model: SectionModel;
  query: string;
  index: number;
}) {
  const id = `search-section-${model.section}`;
  const more = model.total > SECTION_PREVIEW_SIZE;
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-2 animate-in fade-in-0 slide-in-from-bottom-1 fill-mode-both duration-(--ca-dur-short) ease-enter motion-reduce:animate-none"
      style={{ animationDelay: `${Math.min(index, 5) * 40}ms` }}
    >
      <SectionHeader
        model={model}
        id={id}
        action={
          more ? (
            <Link
              href={seeAllHref(model.section, query)}
              underline="none"
              className={SEE_ALL_LINK}
            >
              See all
              <span className="sr-only"> {model.label.toLowerCase()}</span>
              <ChevronRight
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-4 text-ink-3"
              />
            </Link>
          ) : undefined
        }
      />
      <RowCard section={model.section}>
        {model.rows.slice(0, SECTION_PREVIEW_SIZE).map((row) => (
          <Row key={row.key} section={model.section} row={row} />
        ))}
      </RowCard>
    </section>
  );
}

/**
 * A nothing-found or failure face (Shell-Home "Search, nothing found",
 * "Search, error"): the glyph in a disc, the title, at most one line, one
 * action.
 */
function Notice({
  glyph,
  title,
  line,
  action,
}: {
  glyph: ReactNode;
  title: string;
  line?: string;
  action: ReactNode;
}) {
  return (
    // The kit draws the board's face (FI1-15): the glyph at 48 on a 96
    // disc, the message 20/24 light.
    // Home-desktop `search-none`, `search-error`: centred in the results'
    // 720 column, not the whole page.
    <div data-search-notice="" className="md:max-w-180">
      <EmptyState
        illustration={glyph}
        title={title}
        description={line}
        action={action}
      />
    </div>
  );
}

/**
 * "Add it" (HOM-46): Type it, with the words already in its Name (HOME-10;
 * `/add` opens a camera, which drops them). A barcode's digits go to the
 * camera as a barcode, never as a name (V3-10). The
 * screen's one way on, so it is the filled primary.
 */
export function AddQueryLink({ query }: { query: string }) {
  const code = typedBarcode(query);
  return (
    <Link
      href={
        code === null
          ? `/add/import?mode=type&name=${encodeURIComponent(query)}`
          : addBarcodeHref(code)
      }
      underline="none"
      className={cn(buttonVariants({ variant: "default" }), "min-h-11")}
    >
      <Add aria-hidden strokeWidth={ICON_STROKE} />
      Add it
      <span className="sr-only"> &ldquo;{query}&rdquo;</span>
    </Link>
  );
}

/** "See all": one kind, every row it holds, its chip lit above. */
function OpenSection({
  section,
  model,
  query,
  unanswered,
  showMore,
}: {
  section: SearchKind;
  model: SectionModel | undefined;
  query: string;
  unanswered: boolean;
  showMore: string | null;
}) {
  const label = SECTION_LABELS[section];
  if (model === undefined) {
    return unanswered ? (
      <Notice
        glyph={<ErrorIcon aria-hidden strokeWidth={1.5} />}
        title={`Couldn't search ${label.toLowerCase()}`}
        line="Check the connection, then try again."
        action={<RetrySearchButton />}
      />
    ) : (
      <Notice
        glyph={<Search aria-hidden strokeWidth={1.5} />}
        title={`No ${label.toLowerCase()} called “${query}”`}
        action={
          <Link
            href={allResultsHref(query)}
            underline="none"
            className={cn(buttonVariants({ variant: "outline" }), "min-h-11")}
          >
            Search all
          </Link>
        }
      />
    );
  }
  const id = `search-section-${section}`;
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-2"
      data-search-open-section={section}
    >
      <SectionHeader
        model={model}
        id={id}
        action={
          // HOM-45 (A-101): the opened Places keep their way to the map.
          section === "places" ? (
            <Link
              href={mapSearchHref(query)}
              underline="none"
              className={QUIET_LINK}
            >
              Map
            </Link>
          ) : undefined
        }
      />
      <RowCard section={section}>
        {model.rows.map((row) => (
          <Row key={row.key} section={section} row={row} />
        ))}
      </RowCard>
      {/* F-99: See all holds one read's rows; when the total is more, it says
          so and how to reach the rest, rather than ending as if complete. */}
      {(model.total > model.rows.length || model.totalIsLowerBound) &&
        model.rows.length > 0 && (
          <p className="t-cap m-0 text-ink-2" data-search-capped>
            The first {model.rows.length} of {totalLabel(model)}.
            {showMore === null &&
              " To see others, add the maker, style or year to your search."}
          </p>
        )}
      {/* HOME-20: in place, so Back from a row returns to the longer list. */}
      {showMore !== null && (
        <Link
          href={showMore}
          replace
          scroll={false}
          underline="none"
          className={cn(QUIET_LINK, "self-start")}
        >
          Show more
          <span className="sr-only"> {label.toLowerCase()}</span>
        </Link>
      )}
    </section>
  );
}

const kindList = (sections: readonly SearchKind[]) =>
  sections.map((section) => SECTION_LABELS[section].toLowerCase()).join(", ");

/**
 * Universal search's results (X12; Shell-Home "Search results"): the kind
 * chips with their counts, then the kinds that found something, in order,
 * with their real totals ("200+" when the API's count is a lower bound) and
 * See all; or the one kind See all opened, its chip lit; or one empty or
 * error face.
 *
 * Server-renderable: the client islands are the chips, the recents' record
 * and the person rows.
 */
export function SearchSections({
  query,
  sections,
  focus,
  semanticSearch,
  showMore = null,
  unanswered = false,
  failed = [],
}: {
  query: string;
  sections: readonly SectionModel[];
  /** `?in=`: the kind "See all" opened, or null for every kind. */
  focus: SearchKind | null;
  /** Where Show more goes under an opened kind, when it would load rows. */
  showMore?: string | null;
  /** D25: false says the deployment matches names only. */
  semanticSearch: boolean | null;
  /**
   * Every search asked for failed (`searchUnanswered`): an error, not
   * "Nothing called", which the page cannot know.
   */
  unanswered?: boolean;
  /** Kinds whose search failed while others answered: one row says so. */
  failed?: readonly SearchKind[];
}) {
  const rail = (
    <ScopeRail
      query={query}
      focus={focus}
      // FI1-15: the counts stay when a kind is picked, and a kind that
      // found nothing gets no chip.
      counts={sections.map((model) => ({
        section: model.section,
        label: totalLabel(model),
      }))}
    />
  );

  if (focus !== null) {
    return (
      <div className="flex flex-col gap-4">
        {rail}
        <SearchQuickLook
          search={`${focus}:${query}`}
          rows={lookOrder(sections, focus)}
        >
          <OpenSection
            section={focus}
            model={sections.find((model) => model.section === focus)}
            query={query}
            unanswered={unanswered}
            showMore={showMore}
          />
        </SearchQuickLook>
      </div>
    );
  }

  if (sections.length === 0 && unanswered) {
    return (
      <Notice
        glyph={<ErrorIcon aria-hidden strokeWidth={1.5} />}
        title="Couldn't search"
        line="Check the connection, then try again."
        action={<RetrySearchButton />}
      />
    );
  }

  // F-96: nothing found, but a kind could not be searched: the page does
  // not know there is no match there, so it says which, and offers no Add
  // (the drink may well exist).
  if (sections.length === 0 && failed.length > 0) {
    return (
      <Notice
        glyph={<ErrorIcon aria-hidden strokeWidth={1.5} />}
        title={`Couldn't search ${kindList(failed)}`}
        line="Check the connection, then try again."
        action={<RetrySearchButton />}
      />
    );
  }

  if (sections.length === 0) {
    const mistyped = mistypedBarcode(query);
    return (
      <Notice
        glyph={<Search aria-hidden strokeWidth={1.5} />}
        title={
          typedBarcode(query) === null
            ? `Nothing called “${query}”`
            : mistyped
              ? `No drink matches ${query}`
              : `No drink matches barcode ${query}`
        }
        {...(mistyped ? { line: MISTYPED_WORDS } : {})}
        action={<AddQueryLink query={query} />}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6" data-search-sections>
      {rail}
      {semanticSearch === false && (
        <p className="t-cap m-0 rounded-md bg-raised px-3 py-2 text-ink-2">
          Matching names only
        </p>
      )}
      {/* F-42: J/K, Enter and the desktop pane over these rows. */}
      <SearchQuickLook search={query} rows={lookOrder(sections, null)}>
        <div className="flex flex-col gap-6">
          {sections.map((model, index) => (
            <PreviewSection
              key={model.section}
              model={model}
              query={query}
              index={index}
            />
          ))}
        </div>
      </SearchQuickLook>
      {failed.length > 0 && (
        <div
          role="status"
          className="flex min-h-14 items-center gap-3 rounded-md bg-card px-3"
        >
          <CloudOff
            aria-hidden
            strokeWidth={ICON_STROKE}
            className="size-5 shrink-0 text-glyph"
          />
          <span className="t-cap min-w-0 flex-1 text-ink-2">
            Couldn&apos;t search {kindList(failed)}
          </span>
          <RetrySearchButton quiet />
        </div>
      )}
    </div>
  );
}
