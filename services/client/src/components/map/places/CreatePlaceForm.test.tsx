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

  test("F-57: loading the address ends in the one-character ellipsis", () => {
    const line = pinLineWords({ loading: true, editing: false, address: "" });
    assert.equal(line, "Loading address\u2026");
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

describe("the desktop add dialog's frame (F-184, Map-desktop add/add-busy)", () => {
  const sheet = {
    onCancel: () => {},
    onOpenPlace: () => {},
    kept: { current: null },
  };
  const html = () =>
    render(
      <CreatePlaceForm latitude={43.07} longitude={-89.4} sheet={sheet} />,
    );

  test("the footer holds Cancel and the commit, right-aligned from md", () => {
    const out = html();
    const foot = out.slice(out.indexOf('data-slot="create-place-foot"'));
    assert.match(out, /data-slot="create-place-foot"[^>]*md:justify-end/);
    assert.match(foot, />Cancel</);
    assert.ok(foot.indexOf(">Cancel<") < foot.indexOf('type="submit"'));
    // Phone keeps one full-width commit (the sheet has its own close).
    assert.match(
      foot,
      /data-slot="create-place-cancel"[^>]*hidden md:inline-flex/,
    );
  });

  test("the six kinds are one row from md, not a 3x2 grid", () => {
    assert.match(html(), /<fieldset[^>]*grid-cols-3[^>]*md:flex/);
  });

  test("the address block sits outside More details", () => {
    const out = html();
    const address = out.indexOf('data-slot="place-address"');
    assert.ok(address > 0);
    // Street, city, region, postcode are all inside it.
    for (const label of [
      "Street address",
      "City",
      "State or region",
      "Postal code",
    ]) {
      assert.ok(out.indexOf(label, address) > address, label);
    }
  });

  test("F-282: with an address from the pin, the block stays folded until Add here (the board's one line)", async () => {
    const { addressBlockClass } = await import("./CreatePlaceForm");
    assert.equal(
      addressBlockClass({ detailsOpen: true, known: false, busy: false }),
      "",
    );
    assert.match(
      addressBlockClass({ detailsOpen: false, known: false, busy: true }),
      /^hidden$/,
    );
    // Map-desktop `add`: one address line with More details, no fields.
    assert.match(
      addressBlockClass({ detailsOpen: false, known: true, busy: false }),
      /^hidden$/,
    );
    // F-184 / Map-desktop `add-busy`: adding, from md the fields show.
    assert.match(
      addressBlockClass({ detailsOpen: false, known: true, busy: true }),
      /hidden md:flex/,
    );
  });

  test("F-292: while the pin's address is added, the More details row goes from md (add-busy draws no toggle)", async () => {
    const { detailsRowClass } = await import("./CreatePlaceForm");
    // Map-desktop `add`: one line and More details, everywhere.
    assert.doesNotMatch(detailsRowClass({ inlineAddress: false }), /hidden/);
    // `add-busy`: the fields show from md with no toggle above them; the
    // phone sheet keeps its line and toggle.
    assert.match(
      detailsRowClass({ inlineAddress: true }),
      /(^|\s)md:hidden(\s|$)/,
    );
    assert.doesNotMatch(
      detailsRowClass({ inlineAddress: true }),
      /(^|\s)hidden(\s|$)/,
    );
  });
});

describe("the dialog's labels and who sees it (R-488, Map-desktop add)", () => {
  const html = render(<CreatePlaceForm latitude={43.07} longitude={-89.4} />);

  test("Name and Kind are visible labels from md", () => {
    const label = /<label[^>]*class="([^"]*)"[^>]*>Name<\/label>/.exec(html);
    const legend = /<legend class="([^"]*)">Kind<\/legend>/.exec(html);
    for (const found of [label, legend]) {
      const classes = found?.[1]?.split(" ") ?? [];
      assert.ok(classes.includes("max-md:sr-only"));
      assert.ok(!classes.includes("sr-only"));
    }
  });

  test("a new place says only you see it until it's checked", () => {
    assert.match(
      html,
      /data-slot="who-sees"[^>]*>.*?Only you see it until it(’|&#x27;)s checked\./,
    );
  });
});
