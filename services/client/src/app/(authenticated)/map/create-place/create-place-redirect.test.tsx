/**
 * FS-1: Add a place without a pin (the capture sheets' "Add a place" link)
 * opens the sheet over the live map, instead of dropping the person on the
 * map with nothing open.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";

class Redirect extends Error {
  constructor(readonly to: string) {
    super(`redirect ${to}`);
  }
}
mock.module("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirect(to);
  },
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/map/create-place",
  useSearchParams: () => new URLSearchParams(),
}));

const { default: CreatePlacePage } = await import("./page");
// H5-159: the map reads `?add` through the URL parser (`parseAsFlag`).
const { parseAsFlag } = await import("@/components/map/hooks/map-url");
const addSheetAsked = (raw: string | null): boolean =>
  raw === null ? false : parseAsFlag.parse(raw) === true;

const redirectOf = async (params: Record<string, string>) => {
  try {
    await CreatePlacePage({ searchParams: Promise.resolve(params) });
  } catch (error) {
    if (error instanceof Redirect) return error.to;
    throw error;
  }
  return null;
};

describe("/map/create-place without a pin (FS-1)", () => {
  test("opens the Add a place sheet on the map", async () => {
    const to = await redirectOf({});
    assert.equal(to, "/map?add=1");
    // F-65 (FI3-1): the map reads that URL as a request for the sheet.
    const add = new URL(to ?? "", "http://x").searchParams.get("add");
    assert.equal(addSheetAsked(add), true);
  });
  test("only add=1 or add=true asks for the sheet (F-65)", () => {
    assert.equal(addSheetAsked("1"), true);
    assert.equal(addSheetAsked("true"), true);
    assert.equal(addSheetAsked(null), false);
    assert.equal(addSheetAsked("0"), false);
    assert.equal(addSheetAsked("false"), false);
  });
  test("a pin still opens the form at it", async () => {
    assert.equal(await redirectOf({ lat: "43.07", lng: "-89.4" }), null);
  });
});
