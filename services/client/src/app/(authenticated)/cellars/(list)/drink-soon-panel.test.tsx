/** VA-5: Drink soon's panel has as many cells as rows, so one fills it. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {}, prefetch: () => {} }),
  usePathname: () => "/cellars",
  useSearchParams: () => new URLSearchParams(),
}));
const { DrinkSoonRows } = await import("./DrinkSoonPanel");
type Row = Parameters<typeof DrinkSoonRows>[0]["rows"][number];

const row = (id: string): Row => ({
  id,
  due: "past",
  type: "WINE",
  title: "Barolo",
  meta: "Past its window",
  where: "Home",
  count: 2,
  href: `/cellars/c/wines/${id}`,
  photoUrl: null,
  placeholder: null,
  typical: false,
});
const list = (count: number) =>
  /<ul[^>]*>/.exec(
    renderToStaticMarkup(
      <DrinkSoonRows panel rows={["a", "b", "c"].slice(0, count).map(row)} />,
    ),
  )?.[0] ?? "";

test("VA-5: one row fills the card, two halve it, three share it", () => {
  assert.doesNotMatch(list(1), /md:grid/);
  assert.match(list(2), /md:grid-cols-2/);
  assert.match(list(3), /md:grid-cols-3/);
});
