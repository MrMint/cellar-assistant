/**
 * STATES-2 / PLC-10 / MC-error: a failed places fetch is the Map board's
 * pill, "Couldn't load places" with Try again, never the transport's words.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { stripStyleBlocks } from "@/test-support/markup";
import { MapErrorBanner } from "./MapErrorBanner";

const render = (node: React.ReactNode) =>
  stripStyleBlocks(renderToStaticMarkup(node));

describe("MapErrorBanner, a failed places fetch (STATES-2)", () => {
  test("is the pill with Try again, never the transport's words", () => {
    const html = render(<MapErrorBanner message="[Network] Failed to fetch" />);
    assert.match(html, /role="alert"/);
    assert.match(html, /data-slot="map-status-pill"/);
    assert.ok(html.includes("Couldn&#x27;t load places"));
    assert.ok(html.includes("Try again"));
    assert.doesNotMatch(html, /Failed to fetch/);
  });

  test("an error the app can dismiss keeps its own words and Dismiss", () => {
    const html = render(
      <MapErrorBanner
        message="Location is off for this site."
        onDismiss={() => {}}
      />,
    );
    assert.ok(html.includes("Location is off for this site."));
    assert.match(html, /aria-label="Dismiss"/);
  });
});
