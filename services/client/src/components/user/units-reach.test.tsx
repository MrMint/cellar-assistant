/**
 * F-158 (H5C-me-1): the Units setting reaches every screen that writes a
 * distance. Each distance formatter takes the device's units (kilometers by
 * default, so a caller that passes none keeps the board's m/km), and a screen
 * reading `useUnits()` redraws in miles once Settings chooses them.
 * F-159 / F-160 ride along: /users/edit shows the sign-in email, and the
 * header no longer passes the retired `breadcrumbs=`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({
  url: "http://localhost/places/new",
  width: 390,
  height: 844,
});
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { writeUnits } = await import("./units");
const { formatMetres } = await import("@/components/home/landing");
const { nearRowWords } = await import("@/components/home/near");
const { distanceLabel } = await import("@/components/search/universal-search");
const { distanceWords, placeMeta, placeRowLabel } =
  await import("@/components/map/core/map-places");
const { seenAtDistance } = await import("@/components/item/seen-at");
const { formatDistance } = await import("@/lib/capture/menu-place");
const { distanceFromYou, nearbyLine } =
  await import("@/components/capture/place/place-words");
const { fromYouWords } = await import("@/components/map/core/PlaceQuickLook");
const { duplicateLine, DuplicatePlaceCheck } =
  await import("@/components/map/places/DuplicatePlaceCheck");
type DuplicatePlace = Parameters<typeof duplicateLine>[0];
type PlaceResult = Parameters<typeof placeMeta>[0];

const NNBSP = " ";
/** One mile and a bit: 1.6 km, 1.0 mi. */
const MILE = 1609.344;

describe("every distance formatter writes the chosen units (F-158)", () => {
  test("kilometers stay the default: a caller that passes none is unchanged", () => {
    assert.equal(formatMetres(MILE), `1.6${NNBSP}km`);
    assert.equal(distanceLabel(MILE), `1.6${NNBSP}km`);
    assert.equal(distanceWords(MILE), `1.6${NNBSP}km`);
    assert.equal(seenAtDistance(MILE), "1.6 km");
    assert.equal(formatDistance(MILE), "1.6 km");
  });

  test("kilometers, asked for, are the same words", () => {
    assert.equal(formatMetres(MILE, "km"), `1.6${NNBSP}km`);
    assert.equal(distanceLabel(MILE, "km"), `1.6${NNBSP}km`);
    assert.equal(distanceWords(MILE, "km"), `1.6${NNBSP}km`);
    assert.equal(seenAtDistance(MILE, "km"), "1.6 km");
    assert.equal(formatDistance(MILE, "km"), "1.6 km");
  });

  test("miles: each of the five formatters", () => {
    const mile = `1.0${NNBSP}mi`;
    assert.equal(formatMetres(MILE, "mi"), mile);
    assert.equal(distanceLabel(MILE, "mi"), mile);
    assert.equal(distanceWords(MILE, "mi"), mile);
    assert.equal(seenAtDistance(MILE, "mi"), mile);
    assert.equal(formatDistance(MILE, "mi"), mile);
    assert.equal(seenAtDistance(400, "mi"), `0.2${NNBSP}mi`);
    assert.equal(formatDistance(32_187, "mi"), `20${NNBSP}mi`);
  });

  test('"Here" stays "Here" in miles; nothing to write stays nothing', () => {
    assert.equal(distanceLabel(10, "mi"), "Here");
    assert.equal(distanceWords(10, "mi"), "Here");
    assert.equal(seenAtDistance(null, "mi"), null);
    assert.equal(formatDistance(Number.NaN, "mi"), "");
  });

  test("the lines built on them carry the units through", () => {
    assert.equal(distanceFromYou(MILE, "mi"), `1.0${NNBSP}mi from you`);
    assert.equal(
      nearbyLine("wine_bar", MILE, "mi"),
      `Wine bar · 1.0${NNBSP}mi from you`,
    );
    assert.equal(fromYouWords(MILE, "mi"), `1.0${NNBSP}mi from you`);
    const dup = {
      id: "p1",
      name: "Bar Centro",
      primary_category: "cocktail_bar",
      distance_m: MILE,
    } as unknown as DuplicatePlace;
    assert.equal(
      duplicateLine(dup, "mi"),
      `Cocktail bar · 1.0${NNBSP}mi from the pin`,
    );
    const place = {
      id: "p1",
      name: "Bar Centro",
      primary_category: "cocktail_bar",
      categories: [],
      location: { type: "Point", coordinates: [0, 0] },
    } as unknown as PlaceResult;
    // One mile north of the equator at the prime meridian.
    const origin = { latitude: MILE / 111_195, longitude: 0 };
    assert.match(placeMeta(place, origin, null, "mi"), /1\.0 mi$/);
    assert.match(placeRowLabel(place, origin, null, "mi"), /1\.0 mi$/);
    const near = nearRowWords(
      {
        id: "p1",
        name: "Bar Centro",
        primaryCategory: "cocktail_bar",
        distanceMeters: MILE,
        band: null,
      } as unknown as Parameters<typeof nearRowWords>[0],
      "mi",
    );
    assert.match(near.meta, /1\.0 mi/);
  });
});

describe("a screen redraws in miles when Settings chooses them (F-158)", () => {
  // START-26: unset, the units are the locale's (en-US here: miles).
  beforeEach(() => writeUnits("km"));
  afterEach(() => {
    act(() => writeUnits("km"));
    document.body.innerHTML = "";
  });

  test("Already on the map? reads the device's units", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const dup = {
      id: "p1",
      name: "Bar Centro",
      primary_category: "cocktail_bar",
      distance_m: MILE,
    } as unknown as DuplicatePlace;
    act(() => {
      root.render(
        <DuplicatePlaceCheck
          duplicates={[dup]}
          onSelectExisting={() => {}}
          onConfirmNew={() => {}}
        />,
      );
    });
    assert.ok(
      host.textContent?.includes(`1.6${NNBSP}km from the pin`),
      host.textContent ?? "",
    );
    act(() => writeUnits("mi"));
    assert.ok(
      host.textContent?.includes(`1.0${NNBSP}mi from the pin`),
      host.textContent ?? "",
    );
    act(() => root.unmount());
  });

  test("search's place rows, built on the server, write the device's units", async () => {
    const { placeRows } = await import("@/components/search/universal-search");
    const { ResultRow } =
      await import("@/components/search/sections/ResultRow");
    const rows = placeRows(
      {
        placeSearch: {
          __typename: "PlaceSearchConnection",
          totalCount: 1,
          edges: [
            {
              node: {
                id: "p1",
                name: "Bar Centro",
                primaryCategory: "cocktail_bar",
                location: { lat: MILE / 111_195, lng: 0 },
                locality: "Milwaukee",
                region: "WI",
                reviewStatus: "APPROVED",
                rating: null,
                textRank: 1,
                trigramSimilarity: 1,
                place: null,
              },
            },
          ],
        },
        me: null,
      } as unknown as Parameters<typeof placeRows>[0],
      { bounded: false, origin: { latitude: 0, longitude: 0 } },
    );
    const row = rows.rows[0];
    assert.ok(row, "no place row");
    // The server's words stay kilometers (recents keep them).
    assert.equal(row.description, `Cocktail bar · 1.6${NNBSP}km`);
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => {
      root.render(<ResultRow row={row} />);
    });
    assert.ok(
      host.textContent?.includes(`1.6${NNBSP}km`),
      host.textContent ?? "",
    );
    act(() => writeUnits("mi"));
    assert.ok(
      host.textContent?.includes(`Cocktail bar · 1.0${NNBSP}mi`),
      host.textContent ?? "",
    );
    act(() => root.unmount());
  });
});

describe("START-26: no km to mi flip on load", () => {
  test("the server hides the distance; hydrating in miles agrees with it", async () => {
    window.localStorage.removeItem("ca-units");
    const { renderToString } = await import("react-dom/server");
    const { hydrateRoot } = await import("react-dom/client");
    const { DistanceText } = await import("./units");
    const { NearbySection } = await import("@/components/home/NearbySection");
    const { Client, fetchExchange, Provider } = await import("urql");
    const client = new Client({
      url: "http://localhost/api/graphql",
      exchanges: [fetchExchange],
      fetch: (() => new Promise(() => {})) as unknown as typeof fetch,
    });
    const place = {
      id: "p1",
      name: "Bar Centro",
      primaryCategory: "cocktail_bar",
      distanceMeters: MILE,
      band: null,
      rank: null,
      coordinates: [0, 0.01],
      photoUrl: null,
    } as unknown as NonNullable<
      Parameters<typeof NearbySection>[0]["initialPlaces"]
    >[number];
    const page = (
      <Provider value={client}>
        <DistanceText metres={MILE} />
        <NearbySection
          initialPlaces={[place]}
          cachedLocation={{ latitude: 0, longitude: 0 } as never}
        />
      </Provider>
    );
    const host = document.createElement("div");
    document.body.append(host);
    host.innerHTML = renderToString(page);
    assert.match(host.innerHTML, /<span class="invisible">1\.6/);
    const near = () =>
      host.querySelector(".t-cap.tabular.truncate")?.textContent ?? "";
    // Without its script the row still reads: the kind and the band.
    const seen = host.querySelector(".t-cap.tabular.truncate")?.cloneNode(true);
    (seen as Element).querySelector(".invisible")?.remove();
    assert.equal(seen?.textContent, "Cocktail bar · Not ranked");

    const errors: unknown[] = [];
    const root = await act(async () =>
      hydrateRoot(host, page, {
        onRecoverableError: (error) => errors.push(error),
      }),
    );
    assert.deepEqual(errors, []);
    assert.doesNotMatch(host.innerHTML, /invisible/);
    assert.equal(near(), `Cocktail bar · 1.0${NNBSP}mi · Not ranked`);
    act(() => root.unmount());
    document.body.innerHTML = "";
  });
});

const source = (path: string) =>
  readFileSync(join(import.meta.dir, "..", "..", path), "utf8");

describe("the profile edit page and the header (F-159, F-160)", () => {
  test("/users/edit hands ProfileEditor the sign-in email (F-159)", () => {
    const page = source("app/(authenticated)/users/edit/page.tsx");
    assert.match(page, /email:\s*data\.me\.profile\.email/);
  });

  test("HeaderBar, imported nowhere, is gone (F-160, H-13)", () => {
    assert.ok(
      !existsSync(join(import.meta.dirname, "../common/HeaderBar.tsx")),
    );
  });
});
