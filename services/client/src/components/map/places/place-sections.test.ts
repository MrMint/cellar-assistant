import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ownListEntries, reportedFirst } from "./own-list-entries";
import {
  directionsTarget,
  hoursLines,
  type PlaceListEntry,
  type PlaceWhere,
  phoneWords,
  placePrimary,
  rankLine,
} from "./PlaceSections";
import { formatCategoryName, metersBetween } from "./place-utils";

const place = (extra: Partial<PlaceWhere> = {}): PlaceWhere => ({
  id: "p1",
  name: "Corner Tap",
  street_address: null,
  locality: "Portland",
  region: "OR",
  postcode: null,
  location: null,
  ...extra,
});

describe("directionsTarget", () => {
  test("the street address when there is one", () => {
    const target = directionsTarget(place({ street_address: "12 Main St" }));
    assert.equal(target.label, "Directions");
    assert.match(
      target.url,
      /destination=12%20Main%20St%2C%20Portland%2C%20OR$/,
    );
  });

  test("with no street address, the pin's coordinates, and says so (ruling 5)", () => {
    const target = directionsTarget(
      place({ location: { coordinates: [-122.68, 45.52] } }),
    );
    assert.equal(target.label, "To the pin");
    assert.match(target.url, /destination=45\.52,-122\.68$/);
  });
});

describe("hoursLines", () => {
  test("Google's weekday lines as they are", () => {
    assert.deepEqual(
      hoursLines({ weekdayDescriptions: ["Monday: 9 AM – 5 PM"] }),
      ["Monday: 9 AM – 5 PM"],
    );
  });

  test("periods become a line per day, with Closed for the rest", () => {
    const lines = hoursLines({
      periods: [
        { open: { day: 1, hour: 9, minute: 0 }, close: { day: 1, hour: 17 } },
      ],
    });
    assert.equal(lines.length, 7);
    assert.equal(lines[1], "Monday: 9:00 AM – 5:00 PM");
    assert.equal(lines[0], "Sunday: Closed");
  });

  test("nothing to show is no lines, so Info hides", () => {
    assert.deepEqual(hoursLines(null), []);
    assert.deepEqual(hoursLines(""), []);
  });
});

describe("ownListEntries (CC-3)", () => {
  // The viewer's own list, a friend's and a public list, all ranking it:
  // `Place.tierListEntries` is every list the viewer may see.
  const entries: PlaceListEntry[] = [
    {
      id: "e-friend",
      band: 5,
      tier_list: { id: "t-friend", name: "Ana's bars" },
    },
    {
      id: "e-public",
      band: 4,
      tier_list: { id: "t-public", name: "Best taps" },
    },
    { id: "e-mine", band: 3, tier_list: { id: "t-mine", name: "My bars" } },
    { id: "e-gone", band: 2, tier_list: null },
  ];
  const owners = new Map([
    ["t-friend", "u-friend"],
    ["t-public", "u-stranger"],
    ["t-mine", "u-me"],
  ]);

  test("keeps only lists the viewer made, in order", () => {
    assert.deepEqual(
      ownListEntries(entries, owners, "u-me").map((entry) => entry.id),
      ["e-mine"],
    );
  });

  test("a friend's or a public list is never shown as the viewer's", () => {
    assert.deepEqual(ownListEntries(entries.slice(0, 2), owners, "u-me"), []);
  });

  test("shows nothing while the viewer or an owner is unknown", () => {
    assert.deepEqual(ownListEntries(entries, owners, null), []);
    assert.deepEqual(ownListEntries(entries, new Map(), "u-me"), []);
  });
});

describe("place types through label() (PLC-32, RA-5)", () => {
  test("sentence case, not Title Case", () => {
    assert.equal(formatCategoryName("cocktail_bar"), "Cocktail bar");
    assert.equal(formatCategoryName("wine_bar"), "Wine bar");
    assert.equal(formatCategoryName("liquor_store"), "Liquor store");
  });

  test("the kit's own words win", () => {
    assert.equal(formatCategoryName("cafe"), "Café");
    assert.equal(formatCategoryName("coffee_shop"), "Coffee shop");
    assert.equal(formatCategoryName("eat_and_drink"), "Food and drink");
    assert.equal(formatCategoryName("smoothie_juice_bar"), "Juice bar");
  });
});

describe("the place's one solid button (D10)", () => {
  const base = {
    ranked: false,
    closed: false,
    distanceMeters: 500,
    review: "APPROVED" as const,
  };

  test("not ranked: Add to a list, even closed", () => {
    assert.equal(placePrimary(base), "add");
    assert.equal(placePrimary({ ...base, closed: true }), "add");
  });

  test("ranked: Directions from 50 m out, none nearer, none when closed", () => {
    assert.equal(placePrimary({ ...base, ranked: true }), "directions");
    assert.equal(
      placePrimary({ ...base, ranked: true, distanceMeters: 49 }),
      null,
    );
    assert.equal(
      placePrimary({ ...base, ranked: true, distanceMeters: null }),
      "directions",
    );
    assert.equal(placePrimary({ ...base, ranked: true, closed: true }), null);
  });

  test("yours: Directions under review, Fix it when not approved", () => {
    assert.equal(placePrimary({ ...base, review: "PENDING" }), "directions");
    assert.equal(placePrimary({ ...base, review: "REJECTED" }), "fix");
  });
});

describe("Your rank names its list (O-2)", () => {
  test("of the list's count, then the list", () => {
    assert.equal(
      rankLine({ of: 113, listName: "Every place I've been, ranked" }),
      "of 113 · Every place I've been, ranked",
    );
  });

  const entry = (id: string, listId: string): PlaceListEntry => ({
    id,
    band: 4,
    tier_list: { id: listId, name: listId },
  });

  test("the reported list's entry comes first, so the band sheet edits it", () => {
    const own = [entry("e1", "l1"), entry("e2", "l2"), entry("e3", "l3")];
    assert.deepEqual(
      reportedFirst(own, "l2").map((row) => row.id),
      ["e2", "e1", "e3"],
    );
    assert.equal(reportedFirst(own, "l1"), own);
    assert.equal(reportedFirst(own, null), own);
    // A list that is not the viewer's own never reorders anything.
    assert.equal(reportedFirst(own, "theirs"), own);
  });
});

describe("metersBetween (PLC-31's distance)", () => {
  test("about 111 km per degree of latitude; zero to itself", () => {
    const here = { latitude: 43.07, longitude: -89.4 };
    assert.equal(metersBetween(here, here), 0);
    const north = metersBetween(here, { latitude: 44.07, longitude: -89.4 });
    assert.ok(Math.abs(north - 111_195) < 200, String(north));
  });
});

describe("phoneWords (MAP-36)", () => {
  test("a stored North American number reads as Google writes them", () => {
    assert.equal(phoneWords("+16125550199"), "(612) 555-0199");
    assert.equal(phoneWords("(612) 555-0103"), "(612) 555-0103");
    assert.equal(phoneWords("+44 20 7946 0958"), "+44 20 7946 0958");
  });
});
