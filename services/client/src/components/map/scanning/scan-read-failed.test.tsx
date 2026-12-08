/**
 * PLC-47: a scan that could not be read offers Retake as its one solid
 * button (the capture's menu mode, on the scan's place) and the way back as
 * text, with no pipeline or support text.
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

const { ScanReadFailed } = await import("./MenuScanResults");

describe("ScanReadFailed (PLC-47)", () => {
  test("Retake is solid and opens the menu capture on this place; Back is text", () => {
    const html = renderToStaticMarkup(
      <ScanReadFailed place={{ id: "p1", name: "The Corner" }} />,
    );
    assert.match(html, /href="\/add\?mode=menu&amp;place=p1"[^>]*>Retake</);
    const retake = /<a[^>]*>Retake<\/a>/.exec(html)?.[0] ?? "";
    assert.match(retake, /data-variant="default"/);
    const back = /<a[^>]*>Back to The Corner<\/a>/.exec(html)?.[0] ?? "";
    assert.match(back, /data-variant="ghost"/);
    assert.match(back, /href="\/places\/p1"/);
  });

  test("no place: Retake alone, still the menu mode", () => {
    const html = renderToStaticMarkup(<ScanReadFailed place={null} />);
    assert.match(html, /href="\/add\?mode=menu"/);
    assert.doesNotMatch(html, /Back to/);
  });

  test("no pipeline or support text", () => {
    const html = renderToStaticMarkup(
      <ScanReadFailed place={{ id: "p1", name: "The Corner" }} />,
    );
    assert.doesNotMatch(html, /support|error|contact/i);
  });
});
