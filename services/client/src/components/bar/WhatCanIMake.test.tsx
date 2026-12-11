/**
 * F-56 (WALK-B-12): a bar with bottles but nothing to make, now or one
 * bottle away, still offers a next step.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";
import { stripTags } from "@/test-support/markup";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/recipes/bar",
  useSearchParams: () => new URLSearchParams(),
}));

const { WhatCanIMake } = await import("./WhatCanIMake");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
const render = (node: ReactNode) =>
  renderToStaticMarkup(<Provider value={client}>{node}</Provider>);

describe("What can I make, nothing either side", () => {
  const data = {
    makeNow: [],
    oneBottleAway: [],
    makeNowCount: 0,
    oneBottleAwayCount: 0,
    bottleCount: 10,
    pantryCount: 0,
    scanned: 40,
  };

  test("Nothing to make yet links to the pantry", () => {
    const html = render(<WhatCanIMake data={data} />);
    assert.match(stripTags(html), /From 10 bottles/);
    assert.match(stripTags(html), /Nothing to make yet/);
    assert.match(stripTags(html), /Stock pantry/);
    assert.match(html, /href="\/recipes\/bar\/pantry"/);
  });
});
