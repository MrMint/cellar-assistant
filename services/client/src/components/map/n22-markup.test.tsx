/**
 * D14 markup: the location pre-prompt and the map's error banner (the empty
 * search, N22, is pinned in `places/search-empty-state-markup.test.tsx`).
 * When each shows is tested beside its rule (`search-empty-state.test.ts`,
 * `hooks/geolocation-store.test.ts`); this pins what they say.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { stripStyleBlocks } from "@/test-support/markup";
import {
  LOCATION_PRE_PROMPT_COPY,
  LocationPrePrompt,
} from "./core/LocationPrePrompt";
import {
  MAP_BOTTOM_STACK_Z_INDEX,
  MapBottomStack,
} from "./core/MapBottomStack";
import { MapErrorBanner } from "./core/MapErrorBanner";

const render = (node: React.ReactNode) =>
  stripStyleBlocks(renderToStaticMarkup(node));

describe("LocationPrePrompt (D14)", () => {
  test("one line of why, then Continue (which raises the OS prompt) or Not now", () => {
    const html = render(
      <LocationPrePrompt onContinue={() => {}} onDismiss={() => {}} />,
    );
    assert.ok(html.includes(LOCATION_PRE_PROMPT_COPY));
    assert.equal(LOCATION_PRE_PROMPT_COPY.split(/[.!?]\s/).length, 1);
    assert.match(html, />Continue</);
    assert.match(html, />Not now</);
  });
});

describe("MapErrorBanner (D14 follow-up)", () => {
  test("is a readable alert at the bottom, not under the controls panel", () => {
    const raw = renderToStaticMarkup(
      <MapBottomStack>
        <MapErrorBanner
          message="Location is off for this site."
          onDismiss={() => {}}
        />
      </MapBottomStack>,
    );
    assert.match(raw, /role="alert"/);
    assert.ok(raw.includes("Location is off for this site."));
    assert.match(raw, /aria-label="Dismiss"/);
    // The regression: `top: 80` put it beneath the search/filter panel.
    assert.match(raw, /bottom:40px/);
    assert.doesNotMatch(raw, /top:80px/);
    assert.ok(MAP_BOTTOM_STACK_Z_INDEX > 11, "above the map's own layers");
  });

  test("stacks above the location pre-prompt instead of covering it", () => {
    const html = render(
      <MapBottomStack>
        <MapErrorBanner message="Couldn't load places." />
        <LocationPrePrompt onContinue={() => {}} onDismiss={() => {}} />
      </MapBottomStack>,
    );
    // One column: the error first, then the card, neither positioned alone.
    assert.ok(
      html.indexOf('role="alert"') < html.indexOf('aria-label="Location"'),
    );
    const raw = renderToStaticMarkup(
      <LocationPrePrompt onContinue={() => {}} onDismiss={() => {}} />,
    );
    assert.doesNotMatch(raw, /position:absolute/);
  });

  test("an error the map clears itself offers no dismiss button", () => {
    const html = render(<MapErrorBanner message="Couldn't load places." />);
    assert.doesNotMatch(html, /aria-label="Dismiss"/);
  });

  test("a failed places fetch is the pill with Try again, never the transport's words (STATES-2)", () => {
    const html = render(<MapErrorBanner message="[Network] Failed to fetch" />);
    assert.match(html, /role="alert"/);
    assert.ok(html.includes("Couldn&#x27;t load places"));
    assert.ok(html.includes("Try again"));
    assert.doesNotMatch(html, /Failed to fetch/);
  });
});
