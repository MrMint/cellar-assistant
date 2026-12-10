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

  test("online: the column is the skeleton, with no offline words", () => {
    online = true;
    const column = panel(renderToStaticMarkup(<MapShell />));
    assert.doesNotMatch(column, /offline/);
    assert.match(column, /data-slot="shell-blocks"/);
  });
});
