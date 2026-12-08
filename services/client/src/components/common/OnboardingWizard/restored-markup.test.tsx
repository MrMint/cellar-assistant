/**
 * Render tests for the onboarding flow: the snap-once capture (X05, N21) and
 * the restored pieces it kept — `common/QuickAddCard.tsx` and the old
 * `{T}Form.tsx` in create mode (`82450ad1`).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";
import { stripStyleBlocks, stripTags } from "@/test-support/markup";

mock.module("next/image", () => ({
  default: (props: { alt: string }) => (
    <span data-next-image="art" data-alt={props.alt} />
  ),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/add/wines",
  useSearchParams: () => new URLSearchParams(),
}));

const { ItemOnboarding } = await import("./ItemOnboarding");
const { OnboardingItemForm } = await import("./OnboardingItemForm");
const { emptyDefaults } = await import("./adapter");
const { QuickAddCard } = await import("../QuickAddCard");
const { formDefaultsFromOnboarding, quickAddDefaultsFrom } = await import(
  "./adapter"
);

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
const render = (node: ReactNode) =>
  stripStyleBlocks(
    renderToStaticMarkup(<Provider value={client}>{node}</Provider>),
  );
const text = (html: string) => stripTags(html, " ");
const noop = () => {};

describe("ItemOnboarding (snap-once, X05/N21)", () => {
  test("opens on 'Add wine' and the one camera, with no step to skip", () => {
    const html = render(<ItemOnboarding type="WINE" />);
    const words = text(html);
    assert.match(words, /Add wine/);
    assert.match(html, /data-slot="capture-camera"/);
    assert.match(words, /Type it/);
    // Capture-Camera: the camera is one dark place in both themes.
    assert.match(html, /class="keep-dark/);
    // N21: the old step copy and the scanner's debug line are gone.
    assert.doesNotMatch(words, /Lets |Scanning \(|used for display/);
  });

  test("the heading names the type", () => {
    assert.match(text(render(<ItemOnboarding type="TEA" />)), /Add tea/);
  });

  test("a generic entry preselects no kind (ADD-18, H5-9); the surface's mode row sits under the camera", () => {
    const html = render(
      <ItemOnboarding
        type="WINE"
        chooseType
        leading={<button type="button">Close</button>}
        modeRow={<div data-slot="mode-row" />}
      />,
    );
    const words = text(html);
    assert.match(words, /Close[\s\S]*Add a bottle/);
    // The read gives the kind: no chip row above the viewfinder.
    assert.doesNotMatch(html, /aria-label="What are you adding\?"/);
    // H5-9: the header and the dock are one capture scope with the camera.
    assert.match(
      html,
      /data-slot="capture-scope"[\s\S]*data-slot="capture-camera"/,
    );
    // X06: right under the picture, above the shutter row and "Type it".
    assert.match(
      html,
      /data-slot="capture-camera"[\s\S]*data-slot="mode-row"[\s\S]*Type it/,
    );
  });

  test("a carried photo stands in for the camera until 'Read this label' (X06)", () => {
    const html = render(
      <ItemOnboarding
        type="BEER"
        chooseType
        initialPhoto="data:image/jpeg;base64,AA=="
      />,
    );
    assert.doesNotMatch(html, /data-slot="capture-camera"/);
    assert.match(html, /data-slot="capture-preview"/);
    assert.match(html, /src="data:image\/jpeg;base64,AA=="/);
    assert.match(text(html), /Read this label/);
    assert.match(text(html), /Retake/);
    // No type row: the read gives the kind (ADD-18).
    assert.doesNotMatch(html, /aria-label="What are you adding\?"/);
  });
});

const wine = formDefaultsFromOnboarding("WINE", {
  name: "Château Margaux",
  brandName: "Château Margaux",
  country: "France",
  wine: { vintage: "2015-01-01", style: "RED", region: "Margaux" },
});

describe("QuickAddCard", () => {
  test("name, summary and the two buttons; no countdown (B-223)", () => {
    const html = text(
      render(
        <QuickAddCard
          defaults={quickAddDefaultsFrom("WINE", wine)}
          itemType="WINE"
          confidence={0.93}
          onConfirm={async () => undefined}
          onEdit={noop}
        />,
      ),
    );
    assert.match(html, /Château Margaux/);
    assert.match(html, /2015 · RED · Margaux · France/);
    assert.doesNotMatch(html, /Adding in|% match/);
    assert.match(html, /Not this/);
    assert.match(html, /\+1 bottle/);
  });
});

describe("QuickAddCard with a known item's summary", () => {
  test("the summary given replaces the one built from the read", () => {
    const html = text(
      render(
        <QuickAddCard
          defaults={quickAddDefaultsFrom("WINE", wine)}
          itemType="WINE"
          confidence={0.93}
          summary="2015 · Cabernet Sauvignon"
          onConfirm={async () => undefined}
          onEdit={noop}
        />,
      ),
    );
    assert.match(html, /2015 · Cabernet Sauvignon/);
    assert.doesNotMatch(html, /RED/);
  });
});

describe("OnboardingItemForm (the old {T}Form in create mode)", () => {
  const labels = (html: string) =>
    [...html.matchAll(/<label[^>]*>([^<]*)/g)].map((match) => match[1]);

  test("wine: old field order, Winery (H-55) after Description, Barcode last, 'Add'", () => {
    const html = render(
      <OnboardingItemForm
        type="WINE"
        itemOnboardingId="o"
        defaultValues={wine}
        onCreated={noop}
      />,
    );
    assert.deepEqual(labels(html), [
      "Name",
      "Vintage",
      "Description",
      "Winery",
      "Style",
      "Variety",
      "Country",
      "Region",
      "Alcohol Content",
      "Vineyard Designation",
      "Special Designation",
      "Barcode",
    ]);
    assert.match(html, /value="Château Margaux"/);
    assert.match(html, /value="2015"/);
    assert.match(text(html), /\bAdd\b/);
  });

  test("F-60: typed, the open floor fields say Check this and Add counts them", () => {
    const html = render(
      <OnboardingItemForm
        type="WINE"
        itemOnboardingId="o"
        defaultValues={emptyDefaults()}
        onCreated={noop}
        cellarId="c1"
      />,
    );
    const marks = html.match(/data-slot="floor-mark"/g) ?? [];
    assert.ok(marks.length >= 2, `open floor fields marked (${marks.length})`);
    assert.match(text(html), new RegExp(`${marks.length} left to check`));
    assert.doesNotMatch(text(html), /Read from label/);
  });

  test("F-32 (W1-10): 'Add a bottle', and the footer sticks to the scroller's foot", () => {
    const html = render(
      <OnboardingItemForm
        type="WINE"
        itemOnboardingId="o"
        defaultValues={wine}
        onCreated={noop}
        cellarId="c1"
      />,
    );
    assert.match(text(html), /Add a bottle/);
    assert.doesNotMatch(text(html), /Add bottle/);
    const footer = html.match(/<div[^>]*data-slot="draft-footer"[^>]*>/)?.[0];
    assert.ok(footer !== undefined, "the footer renders");
    // The main scroller is p-4: a sticky bottom-0 box keeps clear of that
    // padding, so a field showed under the footer.
    assert.match(footer, /\bsticky\b/);
    assert.match(footer, /-bottom-4/);
  });

  test("a scanned code pre-fills the Barcode field as printed", () => {
    const html = render(
      <OnboardingItemForm
        type="BEER"
        itemOnboardingId="o"
        defaultValues={formDefaultsFromOnboarding("BEER", {})}
        sessionBarcode="081240050376"
        onCreated={noop}
      />,
    );
    assert.match(html, /value="081240050376"/);
  });
});

describe("OnboardingItemForm: the old create forms' required stars (gap #14b)", () => {
  /** Labels Joy marks required: `<label …>Vintage<span …asterisk…>`. */
  const starred = (html: string) =>
    [...html.matchAll(/<label[^>]*>([^<]*)<span[^>]*asterisk/g)].map(
      (match) => match[1],
    );

  test("sake: Name, Vintage and Category starred, as SakeForm.tsx:192,238", () => {
    const html = render(
      <OnboardingItemForm
        type="SAKE"
        itemOnboardingId="o"
        defaultValues={formDefaultsFromOnboarding("SAKE", {})}
        onCreated={noop}
      />,
    );
    assert.deepEqual(starred(html), ["Name", "Vintage", "Category"]);
  });

  test("tea: Name and Category starred, as TeaForm.tsx:236", () => {
    const html = render(
      <OnboardingItemForm
        type="TEA"
        itemOnboardingId="o"
        defaultValues={formDefaultsFromOnboarding("TEA", {})}
        onCreated={noop}
      />,
    );
    assert.deepEqual(starred(html), ["Name", "Category"]);
  });

  test("the form opts out of native validation, so N03's own messages show", () => {
    const html = render(
      <OnboardingItemForm
        type="WINE"
        itemOnboardingId="o"
        defaultValues={formDefaultsFromOnboarding("WINE", {})}
        onCreated={noop}
      />,
    );
    assert.match(html, /<input[^>]*required/);
    assert.match(html, /<form[^>]*novalidate/i);
  });
});
