/**
 * F-154 (lindex F-106): New list's Kind chips are one radio group, as
 * SegmentedControl is: `role="radiogroup"` named "Kind", each chip a
 * `role="radio"` with `aria-checked`, and only the checked chip a tab stop.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";
import { TooltipProvider } from "@/components/ui/tooltip";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/tier-lists",
  useSearchParams: () => new URLSearchParams(),
}));

const { TierListForm } = await import("./TierListForm");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
const html = () =>
  renderToStaticMarkup(
    <Provider value={client}>
      <TooltipProvider>
        <TierListForm onSubmitted={() => {}} onCancel={() => {}} />
      </TooltipProvider>
    </Provider>,
  );

/** The Kind group's opening tag: the radiogroup labelled by `…-kind`. */
const kindGroup = (markup: string) =>
  markup
    .match(/<div[^>]*>/g)
    ?.find((tag) => tag.includes('role="radiogroup"') && /-kind"/.test(tag)) ??
  "";
/** The opening tag of each radio inside the Kind group. */
const radios = (markup: string) => {
  const group = kindGroup(markup);
  if (group === "") return [];
  const body = markup.slice(markup.indexOf(group) + group.length);
  return (
    body
      .slice(0, body.indexOf("</div>"))
      .match(/<button[^>]*role="radio"[^>]*>/g) ?? []
  );
};

describe("TierListForm Kind (F-154)", () => {
  test("the chips are a radiogroup labelled Kind, not a group of buttons", () => {
    const markup = html();
    const group = kindGroup(markup);
    assert.ok(group !== "", "a radiogroup holds the chips");
    const labelledBy = group.match(/aria-labelledby="([^"]+)"/)?.[1] ?? "";
    assert.match(markup, new RegExp(`id="${labelledBy}"[^>]*>Kind<`));
    assert.doesNotMatch(markup, /<fieldset/);
  });

  test("each kind is a radio; one is checked and is the only tab stop", () => {
    const chips = radios(html());
    assert.ok(chips.length >= 6, `six or more kinds, got ${chips.length}`);
    const checked = chips.filter((tag) => tag.includes('aria-checked="true"'));
    assert.equal(checked.length, 1);
    assert.ok(chips.every((tag) => !tag.includes("aria-pressed")));
    const stops = chips.filter((tag) => !tag.includes('tabindex="-1"'));
    assert.deepEqual(stops, checked);
  });
});
