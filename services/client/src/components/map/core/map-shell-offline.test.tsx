/**
 * F-273 (F-249, FR-23): reaching /map by an in-app navigation while offline
 * leaves the route's shell up (nothing can answer), so the shell's list
 * column says what is wrong and what comes back, never a skeleton that
 * waits for good.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

let online = false;
mock.module("@/hooks/useOnlineStatus", () => ({
  useOnlineStatus: () => online,
}));
mock.module("next/offline", () => ({ useOffline: () => false }));

const { MapShell } = await import("./MapShell");

const panel = (html: string) =>
  /data-slot="map-shell-panel"[^>]*>([\s\S]*?)<\/div><div class="relative/.exec(
    html,
  )?.[1] ?? "no panel";

describe("MapShell offline (F-273)", () => {
  test("offline: the list column is the offline empty state, its placeholders hidden", () => {
    online = false;
    const html = renderToStaticMarkup(<MapShell />);
    const column = panel(html);
    assert.match(column, /You’re offline/);
    assert.match(column, /Your places come back when you’re online again\./);
    // The search pill sits in a row, so it keeps its 44 height (flex-1 in
    // the column grew it to fill the space the placeholders left).
    assert.match(column, /<div class="flex"><div class="flex h-11 /);
    // Every placeholder in the column sits in ShellBlocks, which the shell
    // hides once its wait has failed (offline at once).
    assert.doesNotMatch(
      column.replace(/data-slot="shell-blocks"[\s\S]*$/, ""),
      /data-slot="skeleton"/,
    );
  });

  const shellClass = (html: string) =>
    /<div data-loading-shell="" aria-busy="true" class="([^"]*)"/.exec(
      html,
    )?.[1]
      ?.replaceAll("&amp;", "&")
      .replaceAll("&gt;", ">") ?? "";

  test("F-279: offline, the shell's 'Loading the map…' status is dropped beside the offline states", () => {
    online = false;
    const html = renderToStaticMarkup(<MapShell />);
    assert.match(html, /role="status"[^>]*>Loading the map…/);
    // display:none takes the status out of the accessibility tree once the
    // column says offline, or the wait has failed.
    const classes = shellClass(html).split(" ");
    assert.ok(
      classes.includes(
        "[&:has([data-slot=map-shell-offline])>[role=status]]:hidden",
      ),
      classes.join(" "),
    );
    assert.ok(
      classes.includes("[&:has([data-load-stalled])>[role=status]]:hidden"),
    );
  });

  test("F-280: the failed-load alert is centred over the map area, not after it in the row", () => {
    online = false;
    const classes = shellClass(renderToStaticMarkup(<MapShell />)).split(" ");
    for (const rule of [
      "[&>[data-load-stalled]]:absolute",
      "[&>[data-load-stalled]]:inset-0",
      // From md the 400 panel sits left of the map: the alert starts after it.
      "md:[&>[data-load-stalled]]:left-100",
      "[&>[data-load-stalled]]:flex",
      "[&>[data-load-stalled]]:items-center",
      "[&>[data-load-stalled]]:justify-center",
    ])
      assert.ok(classes.includes(rule), rule);
  });

  test("online: the column is the skeleton, with no offline words", () => {
    online = true;
    const column = panel(renderToStaticMarkup(<MapShell />));
    assert.doesNotMatch(column, /offline/);
    assert.match(column, /data-slot="shell-blocks"/);
  });
});
