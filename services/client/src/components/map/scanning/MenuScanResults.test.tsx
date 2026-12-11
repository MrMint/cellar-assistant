/**
 * F-5 (FR-2): a scan stuck reading says "Couldn't read this menu" with Retry
 * as its one solid button (a fresh photo on this place) and Delete beside it.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/map/scans/s1",
  useSearchParams: () => new URLSearchParams(),
}));

const { ScanStuck } = await import("./MenuScanResults");

describe("ScanStuck (F-5)", () => {
  test("names the failure, and offers Retry and Delete", () => {
    const html = renderToStaticMarkup(
      <ScanStuck place={{ id: "p1" }} onDelete={() => {}} />,
    );
    assert.match(html, /Couldn(&#x27;|')t read this menu/);
    const retry = /<a[^>]*>Retry<\/a>/.exec(html)?.[0] ?? "";
    assert.match(retry, /data-variant="default"/);
    assert.match(retry, /href="\/add\?mode=menu&amp;place=p1"/);
    const del = /<button[^>]*>Delete scan<\/button>/.exec(html)?.[0] ?? "";
    assert.match(del, /data-variant="outline"/);
  });
});
