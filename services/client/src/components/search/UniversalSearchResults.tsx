import { unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { getGeolocationFromCookie } from "@/lib/geo-cookie/server";
import { SearchBarcodeQuery } from "./queries";
import { SearchSections } from "./SearchSections";
import { ServerBarcodeResults } from "./ServerBarcodeResults";
import { checkedBarcode, typedBarcode } from "./search-navigation";
import {
  boundsAround,
  buildSections,
  canShowMore,
  readLimit,
  SEARCH_SECTIONS,
  SearchBottlesQuery,
  SearchBrandsSectionQuery,
  SearchCellarsSectionQuery,
  SearchItemsSectionQuery,
  type SearchKind,
  SearchListsSectionQuery,
  SearchPeopleSectionQuery,
  SearchPlacesSectionQuery,
  type SearchRead,
  SearchRecipesSectionQuery,
  searchUnanswered,
  sectionAnswered,
  sectionsToRead,
  semanticSearchFrom,
  showMoreHref,
} from "./universal-search";

/** The most the place search holds: yours are picked out of these. */
const OWN_PLACES_LIMIT = 50;

/**
 * A section's read, or `undefined` when it failed: logged, and then simply
 * not a section — the other five are still the answer.
 */
const settle = <T,>(section: string, pending: Promise<T>) =>
  pending.catch((error: unknown): undefined => {
    console.error(`[search] the ${section} section failed:`, error);
    return undefined;
  });

/** Whether a drink holds this code; a read that fails says no. */
const isStoredBarcode = async (code: string): Promise<boolean> => {
  const read = await settle(
    "barcode",
    apiServerQuery(SearchBarcodeQuery, { code, first: 1 }),
  );
  const found = unwrapResult(read?.barcode, "Barcode");
  return found.ok && found.data.items.edges.length > 0;
};

/**
 * `/search?q=` (X12): the seven kinds' searches side by side, then one
 * render, so the page settles once instead of six times under the reader's
 * thumb. With `?in=` every kind is still read, so the chips keep their
 * counts (`sectionsToRead`, FI1-15); only that section is drawn. Lists and
 * cellars are your own, read whole and matched by name here (WALK-25).
 *
 * Places are searched around the viewer's last known position (the
 * geolocation cookie the map and Home write) when there is one; without it
 * the section keeps name matches only (`placeRows`). With one, a second read
 * with no area finds your own places by name wherever they are (HOME-2).
 */
export async function UniversalSearchResults({
  query,
  focus,
  show = 1,
}: {
  query: string;
  focus: SearchKind | null;
  /** `?show=`, clamped: how many lengths of the opened kind (HOME-20). */
  show?: number;
}) {
  // VI-1: a barcode typed or pasted here is a scanned one.
  const code = checkedBarcode(query);
  if (code !== null) return <ServerBarcodeResults code={code} />;
  // R-243: a drink may have been saved with a mistyped one, as it was typed.
  const digits = typedBarcode(query);
  if (digits !== null) {
    for (const stored of new Set([digits, query.trim()])) {
      if (await isStoredBarcode(stored))
        return <ServerBarcodeResults code={stored} />;
    }
  }
  const location = await getGeolocationFromCookie();
  const bounds = location === null ? null : boundsAround(location);
  const reads = sectionsToRead();
  const wants = (read: SearchRead) => reads.includes(read);
  const term = query;
  // Only the opened kind grows; the others are read for their chips' counts.
  const limitOf = (read: SearchRead) =>
    readLimit(
      read,
      read === focus || (read === "bottles" && focus === "items") ? show : 1,
    );

  const [
    bottles,
    items,
    places,
    placesAnywhere,
    lists,
    recipes,
    people,
    brands,
    cellars,
  ] = await Promise.all([
    wants("bottles")
      ? settle(
          "bottles",
          apiServerQuery(SearchBottlesQuery, {
            term,
            limit: limitOf("bottles"),
          }),
        )
      : undefined,
    wants("items")
      ? settle(
          "items",
          apiServerQuery(SearchItemsSectionQuery, {
            term,
            limit: limitOf("items"),
          }),
        )
      : undefined,
    wants("places")
      ? settle(
          "places",
          apiServerQuery(SearchPlacesSectionQuery, {
            term,
            limit: limitOf("places"),
            bounds,
          }),
        )
      : undefined,
    wants("places") && bounds !== null
      ? settle(
          "places anywhere",
          apiServerQuery(SearchPlacesSectionQuery, {
            term,
            limit: OWN_PLACES_LIMIT,
            bounds: null,
          }),
        )
      : undefined,
    wants("lists")
      ? settle(
          "lists",
          apiServerQuery(SearchListsSectionQuery, {
            limit: limitOf("lists"),
          }),
        )
      : undefined,
    wants("recipes")
      ? settle(
          "recipes",
          apiServerQuery(SearchRecipesSectionQuery, {
            term,
            limit: limitOf("recipes"),
          }),
        )
      : undefined,
    wants("people")
      ? settle(
          "people",
          apiServerQuery(SearchPeopleSectionQuery, {
            term,
            limit: limitOf("people"),
          }),
        )
      : undefined,
    wants("brands")
      ? settle(
          "brands",
          apiServerQuery(SearchBrandsSectionQuery, {
            term,
            limit: limitOf("brands"),
          }),
        )
      : undefined,
    wants("cellars")
      ? settle(
          "cellars",
          apiServerQuery(SearchCellarsSectionQuery, {
            limit: limitOf("cellars"),
          }),
        )
      : undefined,
  ]);

  const data = {
    bottles,
    items,
    places,
    placesAnywhere,
    lists,
    recipes,
    people,
    brands,
    cellars,
  };
  // Only what the view shows is asked: the bottles read is part of Items.
  const asked = SEARCH_SECTIONS.filter(
    (section) => focus === null || section === focus,
  );
  return (
    <SearchSections
      query={query}
      focus={focus}
      showMore={
        focus !== null && canShowMore(focus, data, show)
          ? showMoreHref(focus, query, show + 1)
          : null
      }
      semanticSearch={semanticSearchFrom(bottles)}
      unanswered={searchUnanswered(asked, data)}
      failed={asked.filter((section) => !sectionAnswered(section, data))}
      sections={buildSections(data, {
        bounded: bounds !== null,
        origin: location,
        term,
      })}
    />
  );
}
