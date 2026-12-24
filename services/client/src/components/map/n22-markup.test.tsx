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
import { MapStatusPill } from "./core/MapStatusPill";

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
        <MapErrorBanner
          message="Location is off for this site."
          onDismiss={() => {}}
        />
        <LocationPrePrompt onContinue={() => {}} onDismiss={() => {}} />
      </MapBottomStack>,
    );
    // One column: the error first, then the card, neither positioned alone.
    const alert = html.indexOf('role="alert"');
    const card = html.indexOf('aria-label="Location"');
    assert.ok(alert >= 0, "the dismissable error is drawn");
    assert.ok(card >= 0, "the pre-prompt is drawn");
    assert.ok(alert < card);
    const raw = renderToStaticMarkup(
      <LocationPrePrompt onContinue={() => {}} onDismiss={() => {}} />,
    );
    assert.doesNotMatch(raw, /position:absolute/);
  });

  // F-241 (F-185): a failed places fetch is said once, in the list (the
  // pill, with Try again); the stack over the map's foot draws no second one.
  test("a places error is the list's one alert, never a second card over the map", () => {
    const html = render(
      <>
        <MapStatusPill status="failed" onRetry={() => {}} />
        <MapBottomStack>
          <MapErrorBanner message="Couldn't load places." />
          <LocationPrePrompt onContinue={() => {}} onDismiss={() => {}} />
        </MapBottomStack>
      </>,
    );
    assert.equal(html.match(/role="alert"/g)?.length ?? 0, 1);
    assert.match(html, /data-slot="map-status-pill"[^>]*data-status="failed"/);
    assert.doesNotMatch(html, /data-slot="map-error"/);
    assert.ok(html.includes("Try again"));
    assert.doesNotMatch(html, /aria-label="Dismiss"/);
  });
});

describe("the map's bottom cards beside the place pane (F-247)", () => {
  test("centre over the map the pane leaves, not under the pane", () => {
    const html = renderToStaticMarkup(
      <MapBottomStack paneOpen>
        <p>card</p>
      </MapBottomStack>,
    );
    // The pane is 440 (w-110): the visible map's centre is half of it right.
    assert.match(html, /calc\(50%\+220px\)/);
    // 440, and the 16 left and 72 right of the card (R-530).
    assert.match(html, /calc\(100%-528px\)/);
    assert.doesNotMatch(
      renderToStaticMarkup(
        <MapBottomStack>
          <p>card</p>
        </MapBottomStack>,
      ),
      /220px/,
    );
  });

  test("where the pane leaves no room, only the location card waits (R-555)", () => {
    const html = renderToStaticMarkup(
      <MapBottomStack paneOpen error={<p>blocked</p>}>
        <p>location</p>
      </MapBottomStack>,
    );
    const [, stack = ""] = /^<div[^>]*class="([^"]*)"/.exec(html) ?? [];
    assert.doesNotMatch(stack, /hidden/);
    // Over the pane (14), whole beside the map's controls.
    assert.match(stack, /max-\[1250px\]:z-\[15\]/);
    assert.match(
      html,
      /<p>blocked<\/p><div class="[^"]*max-\[1250px\]:hidden[^"]*"><p>location/,
    );
  });

  test("stay clear of the map's controls, and hold the toast above (R-530, R-532)", () => {
    const html = renderToStaticMarkup(
      <MapBottomStack>
        <p>card</p>
      </MapBottomStack>,
    );
    // The zoom and locate are 44 wide, 16 from the right.
    assert.match(
      html,
      /left-\[min\(50%,calc\(100%-72px-var\(--card\)\/2\)\)\]/,
    );
    assert.match(html, /\bw-\(--card\)/);
    assert.match(html, /data-bottom-bar/);
  });
});
