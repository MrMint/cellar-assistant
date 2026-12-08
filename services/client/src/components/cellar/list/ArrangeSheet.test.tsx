/**
 * FI2-23 (H5-160): on Finished the Arrange button names the view, as the
 * board's `finished` state draws it ("Finished"), not the shelf's sort.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { CellarStatus } from "../cellarItemsQuery";
import { ArrangeSheet } from "./ArrangeSheet";

const trigger = (status: CellarStatus) =>
  renderToStaticMarkup(
    <ArrangeSheet
      arrangement="a-z"
      onArrangementChange={() => {}}
      status={status}
      onStatusChange={() => {}}
      statusCounts={{ "in-cellar": 3, finished: 1, all: 4 }}
      onJump={() => {}}
      searching={false}
    />,
  );

describe("ArrangeSheet trigger", () => {
  test("Finished: the button reads Finished", () => {
    const out = trigger("finished");
    assert.match(out, /aria-label="Arrange: Finished"/);
    assert.match(out, /<\/svg>Finished<\/button>/);
  });

  test("the shelf: the button reads its sort", () => {
    const out = trigger("in-cellar");
    assert.match(out, /aria-label="Arrange: Name, A to Z"/);
    assert.doesNotMatch(out, /Finished<\/button>/);
  });
});
