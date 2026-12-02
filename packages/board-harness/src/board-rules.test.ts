import assert from "node:assert/strict";
import { test } from "node:test";
import { frameOf, normalise, stateProp, themesOf } from "./board-rules.ts";

const en = (...options: string[]) => ({ editor: "enum", options });

test("stateProp takes start, then show, then state", () => {
  assert.equal(stateProp({ start: en("a"), show: en("b") }), "start");
  assert.equal(stateProp({ show: en("b"), state: en("c") }), "show");
  assert.equal(stateProp({ state: en("c") }), "state");
  assert.equal(stateProp({ ai: en("x") }), null);
});

test("stateProp honours the entry's prop, and only when it is an enum", () => {
  assert.equal(
    stateProp({ start: en("a"), gps: en("on") }, { prop: "gps" }),
    "gps",
  );
  assert.equal(stateProp({ start: en("a"), gps: 1 }, { prop: "gps" }), null);
});

test("themesOf reads the theme enum, dark alone without one", () => {
  assert.deepEqual(themesOf({ theme: en("dark", "light") }), ["dark", "light"]);
  assert.deepEqual(themesOf({}), ["dark"]);
});

test("frameOf reads $preview and lets the entry override the width", () => {
  assert.deepEqual(frameOf({ $preview: { width: 390, height: 844 } }), {
    width: 390,
    height: 844,
    viewport: "phone",
  });
  assert.equal(
    frameOf({ $preview: { width: 1440, height: 900 } }).viewport,
    "desktop",
  );
  assert.equal(
    frameOf(
      { $preview: { width: 1440, height: 900 } },
      { props: { width: 1024 } },
    ).width,
    1024,
  );
});

test("normalise folds quotes, entities and space", () => {
  assert.equal(normalise("It’s  “here” &amp; now"), `It's "here" & now`);
});
