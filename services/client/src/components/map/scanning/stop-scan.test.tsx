/**
 * H5-86 — Stop on a scan still reading: an outlined "Stop" (FR-1) that sends
 * `stopMenuScan` for this scan, and a stopped scan's card goes away.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { print } from "graphql";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";
import { StopMenuScanMutation } from "../queries";
import { StopScan } from "./StopScan";

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});

describe("StopScan (H5-86)", () => {
  test("an outlined Stop", () => {
    const html = renderToStaticMarkup(
      <Provider value={client}>
        <StopScan scanId="s1" onStopped={() => {}} />
      </Provider>,
    );
    assert.match(html, /data-variant="quiet-outline"[^>]*>Stop</);
  });

  test("the mutation names the scan and reads back `stopped`", () => {
    const doc = print(StopMenuScanMutation);
    assert.match(doc, /stopMenuScan\(menuScanId: \$menuScanId\)/);
    assert.match(doc, /\bstopped\b/);
  });
});
