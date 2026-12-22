/**
 * The band sheet's radios and its Exact position… row (FI2-19, Cellars-Pour
 * `band`): every band draws a radio, the current one filled with a check;
 * Exact position… is a row with a chevron.
 *
 *   bun test src/components/app/parts/BandSheet.test.tsx
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { BandSheetContent } from "./BandSheet";

const sheet = (
  over: Partial<Parameters<typeof BandSheetContent>[0]> = {},
): string =>
  renderToStaticMarkup(
    <BandSheetContent
      open
      onOpenChange={() => {}}
      subject="Sencha"
      rank={3}
      band={4}
      listName="Teas"
      listType="tea"
      counts={{ 5: 1, 4: 9 }}
      onChoose={() => {}}
      onExactPosition={() => {}}
      onRemove={() => {}}
      {...over}
    />,
  );

const radios = (markup: string): string[] =>
  [...markup.matchAll(/<span[^>]*data-slot="band-radio"[^>]*>/g)].map(
    (m) => m[0],
  );

describe("BandSheet radios (FI2-19)", () => {
  test("all five bands draw a radio, not only the chosen one", () => {
    const all = radios(sheet());
    assert.equal(all.length, 5);
  });

  test("an unselected radio is a 1.5 px ink-3 ring; the current one is filled", () => {
    const all = radios(sheet());
    const filled = all.filter((r) => /\bbg-act\b/.test(r));
    assert.equal(filled.length, 1, "one filled radio, the current band");
    const rings = all.filter((r) =>
      r.includes("shadow-[inset_0_0_0_1.5px_var(--color-ink-3)]"),
    );
    assert.equal(rings.length, 4);
  });

  test("the current band's row is checked and the radio is inside it", () => {
    const markup = sheet();
    const current =
      /<button[^>]*aria-checked="true"[^>]*>([\s\S]*?)<\/button>/.exec(
        markup,
      )?.[1] ?? "";
    assert.match(current, /Very good/);
    assert.match(current, /bg-act/);
  });
});

describe("Exact position… (FI2-19)", () => {
  test("a row with a chevron when the caller offers it", () => {
    const row =
      /<button[^>]*>((?:(?!<\/button>)[\s\S])*Exact position…[\s\S]*?)<\/button>/.exec(
        sheet(),
      )?.[1] ?? "";
    assert.ok(row, "Exact position… is drawn");
    assert.equal((row.match(/<svg/g) ?? []).length, 2, "lead icon + chevron");
  });

  test("absent when the caller has nowhere to send it", () => {
    assert.doesNotMatch(
      sheet({ onExactPosition: undefined }),
      /Exact position/,
    );
  });
});
