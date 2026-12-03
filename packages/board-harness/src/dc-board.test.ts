// Suite for dc-board.ts (ported from node-red-config tools/review-harness/dc-board.test.mjs): a
// board rendered without the canvas runtime, one state and theme at a time. The board is synthetic
// and loads nothing off the machine: no board's own data.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { loadBoard, pageFor, propsFor, renderFor } from "./dc-board.ts";

const FIXTURES = fileURLToPath(new URL("../test-fixtures/", import.meta.url));
const CRATE = readFileSync(
  join(FIXTURES, "boards", "phone", "Crate.dc.html"),
  "utf8",
);

describe("dc-board", () => {
  it("fills holes, branches and repeats from the board's own script, one state at a time", () => {
    const board = loadBoard(CRATE, "Crate");
    assert.equal(board.title, "Test · Crate");
    assert.deepEqual(board.size, { width: 390, height: 844 });
    const full = pageFor(board, { step: "Full", theme: "light" });
    assert.match(full, /<h1>Full<\/h1>/);
    assert.match(full, /class="fx light"/);
    assert.doesNotMatch(full, /Nothing here yet/);
    assert.match(full, /<button aria-label="Alpha Red">Alpha Red 0<\/button>/);
    assert.match(
      full,
      /<button aria-label="Beta White">Beta White 1<\/button>/,
    );
    assert.match(full, /<meta name="viewport" content="width=390">/);
    assert.match(full, /\.fx\.dark\{background:#111111/);
    const empty = pageFor(board, { step: "Empty", theme: "dark" });
    assert.match(empty, /<p>Nothing here yet<\/p>/);
    assert.match(empty, /class="fx dark"/);
    assert.doesNotMatch(empty, /<button/);
  });

  it("sets the state prop and the theme enum, and holds every other prop at its default or the entry's", () => {
    const board = loadBoard(CRATE);
    assert.deepEqual(propsFor(board, { step: "Empty", theme: "light" }), {
      start: "Empty",
      theme: "light",
      tray: "shut",
    });
    assert.deepEqual(
      propsFor(board, { step: "Full", props: { tray: "open" } }),
      { start: "Full", theme: "dark", tray: "open" },
    );
    assert.match(
      pageFor(board, { step: "Full", props: { tray: "open" } }),
      /Tray open/,
    );
  });

  it("puts the step on the entry's prop when it names one", () => {
    const board = loadBoard(CRATE);
    assert.deepEqual(propsFor(board, { step: "open", prop: "tray" }), {
      start: "Full",
      theme: "dark",
      tray: "open",
    });
  });

  it("refuses a board it cannot render", () => {
    assert.throws(
      () => loadBoard("<p>no markup</p>", "A"),
      /A has no <x-dc> markup/,
    );
    assert.throws(
      () => loadBoard("<x-dc></x-dc>", "A"),
      /has no data-dc-script/,
    );
    assert.throws(
      () =>
        loadBoard(
          "<x-dc></x-dc><script data-dc-script data-props='{}'>const x = 1;</script>",
          "A",
        ),
      /defines no Component/,
    );
    const unclosed = loadBoard(CRATE.replace("</sc-if>", ""));
    assert.throws(
      () => pageFor(unclosed, { step: "Full" }),
      /<sc-if> is never closed/,
    );
  });

  it("plays the board's own first load before the shot: skeleton, then content", () => {
    const loader = loadBoard(
      readFileSync(join(FIXTURES, "boards-loading", "Loader.dc.html"), "utf8"),
      "Loader",
    );
    const ready = renderFor(loader, { step: "Ready", theme: "dark" });
    assert.match(ready.html, /<h1>Ranked list<\/h1>/);
    assert.doesNotMatch(ready.html, /Skeleton rows/);
    assert.match(ready.html, /Ticks 3/);
    assert.equal(ready.note, null);
    // A loading state held on purpose, for longer than the horizon, stays loading, and says so.
    const held = renderFor(loader, { step: "Held", theme: "dark" });
    assert.match(held.html, /Skeleton rows/);
    assert.doesNotMatch(held.html, /Ranked list/);
    assert.match(
      held.note ?? "",
      /held at 1500 ms: a timer due at 4000 ms did not run/,
    );
    // A shorter horizon stops a load midway: the skeleton the lead's smoke run caught.
    assert.match(pageFor(loader, { step: "Ready" }, 200), /Skeleton rows/);
  });
});
