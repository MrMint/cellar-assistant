/**
 * `placeOutsideCountry` (`place-country.ts`). The refused rows are real ones
 * from the 2026-12-10 production dump; the kept rows are real places at the
 * edges of the US extent, so a box drawn too tight fails here.
 */
import { describe, expect, it } from "vitest";
import { placeOutsideCountry } from "./place-country.ts";

const at = (lat: number, lng: number) => ({ lat, lng });

describe("placeOutsideCountry", () => {
  it.each([
    [
      "Cobblestone Hotel & Suites - Erie, PA, swapped",
      "US",
      at(-80.105079, 42.128226),
    ],
    [
      "Days Inn Harrisburg North, longitude sign flipped",
      "US",
      at(40.315403, 76.898213),
    ],
    [
      "Windjammer, South Burlington VT, a digit dropped",
      "US",
      at(0.444689, -73.179562),
    ],
    ["a Tokyo cafe filed as Long Island City, NY", "US", at(35.712, 139.795)],
    [
      "Kwa 8 Lounge, Port Elizabeth, in Antarctica",
      "ZA",
      at(-70.0806723, 10.7149124),
    ],
    [
      "Fratelli della cotoletta, Turin, in Antarctica",
      "IT",
      at(-79.120159, -52.2593236),
    ],
  ])("refuses %s", (_, country, point) => {
    expect(placeOutsideCountry(country, point)).not.toBeNull();
  });

  it.each([
    ["Erie, PA", "US", at(42.128226, -80.105079)],
    ["Key West, FL", "US", at(24.5551, -81.78)],
    ["Northwest Angle, MN", "US", at(49.3446, -95.0628)],
    ["Lubec, ME", "US", at(44.8601, -66.9849)],
    ["Utqiagvik, AK", "US", at(71.2906, -156.7887)],
    ["Adak, AK (west of Hawaii)", "US", at(51.88, -176.658)],
    ["Attu, AK (east of the antimeridian)", "US", at(52.93, 172.9)],
    ["Honolulu, HI", "US", at(21.3069, -157.8583)],
    ["Midway Atoll", "US", at(28.2072, -177.3735)],
    ["San Juan, PR", "US", at(18.4655, -66.1057)],
    ["Hagåtña, Guam", "US", at(13.4757, 144.7489)],
    ["Songsong, Rota (filed US by Overture)", "US", at(14.1378, 145.14)],
    ["Pago Pago, American Samoa", "US", at(-14.2756, -170.702)],
    ["McMurdo Station", "AQ", at(-77.846, 166.676)],
    ["Ushuaia, AR (north of 60°S)", "AR", at(-54.8019, -68.303)],
    ["a country with no extent: Usinsk, RU", "RU", at(65.9947, 57.5719)],
    ["no stated country, anywhere", null, at(-80, 42)],
  ])("keeps %s", (_, country, point) => {
    expect(placeOutsideCountry(country, point)).toBeNull();
  });

  it("reads the country code case-insensitively", () => {
    expect(placeOutsideCountry("us", at(-80.1, 42.1))).not.toBeNull();
  });
});
