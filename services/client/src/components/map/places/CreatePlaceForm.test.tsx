/**
 * F-181 (RV1-15): the create sheet's copy is the boards' (Map `create`,
 * Places-Place add): the name field reads "Name of the place", and a pin
 * with no address reads "No address here".
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";
import { stripStyleBlocks } from "@/test-support/markup";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/map",
  useSearchParams: () => new URLSearchParams(),
}));

const { CreatePlaceForm, pinLineWords } = await import("./CreatePlaceForm");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
const render = (node: ReactNode) =>
  stripStyleBlocks(
    renderToStaticMarkup(<Provider value={client}>{node}</Provider>),
  );

describe("the create sheet's copy (F-181)", () => {
  test('the name field reads "Name of the place"', () => {
    const html = render(<CreatePlaceForm latitude={43.07} longitude={-89.4} />);
    assert.match(html, /placeholder="Name of the place"/);
    assert.doesNotMatch(html, /as it.s signed/);
  });

  test('a pin with no address reads "No address here"', () => {
    const line = pinLineWords({ loading: false, editing: false, address: "" });
    assert.equal(line, "No address here");
  });

  test("a pin with an address reads the address alone", () => {
    const line = pinLineWords({
      loading: false,
      editing: false,
      address: "118 King St, Madison",
    });
    assert.equal(line, "118 King St, Madison");
  });
});
