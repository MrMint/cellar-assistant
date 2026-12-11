/**
 * F-82 / F-83: on /taste-profile each row link's accessible name starts with
 * the text the row shows. The check mirrors axe 4.14's
 * label-content-name-mismatch: it joins the link's text nodes with nothing
 * (aria-hidden text included, as axe does), tokenises, and wants those tokens
 * at the start of the name. "Tea95" or "TTTest Two30 of 38" fail it.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AgreeWithFriends, type FriendAgreement } from "./AgreeWithFriends";
import { BuiltFrom } from "./ProfileSections";

const decode = (text: string): string =>
  text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");

const tokens = (text: string): string[] =>
  decode(text)
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t !== "");

/** Each `<a>`'s aria-label and its visible text, joined as axe joins it. */
const links = (markup: string): { name: string; visible: string }[] =>
  [...markup.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    name: /aria-label="([^"]*)"/.exec(m[1] ?? "")?.[1] ?? "",
    visible: (m[2] ?? "").replace(/<[^>]*>/g, ""),
  }));

const assertNamesStartWithVisible = (markup: string, expected: number) => {
  const found = links(markup);
  assert.equal(found.length, expected);
  for (const { name, visible } of found) {
    const shown = tokens(visible);
    assert.ok(shown.length > 0, `link "${name}" shows no text`);
    assert.deepEqual(
      tokens(name).slice(0, shown.length),
      shown,
      `name "${decode(name)}" does not start with "${decode(visible)}"`,
    );
  }
};

const friend = (
  name: string,
  shared: number,
  agreed: number | null,
): FriendAgreement => ({
  userId: `u-${name}`,
  name,
  avatarUrl: null,
  counts: { shared, agreed, byType: [] },
});

describe("taste profile row names (F-82, F-83)", () => {
  test("What it's built from: 'Tea 95' starts the name", () => {
    const markup = renderToStaticMarkup(
      <BuiltFrom
        types={[
          { itemType: "TEA", count: 95 },
          { itemType: "BEER", count: 19 },
        ]}
      />,
    );
    assertNamesStartWithVisible(markup, 2);
  });

  test("Agree with friends: 'Test Two 30 of 38' starts the name", () => {
    const markup = renderToStaticMarkup(
      <AgreeWithFriends
        friends={[friend("Test Two", 38, 30), friend("Maya Chen", 2, null)]}
        onRetry={() => {}}
        primary={false}
      />,
    );
    assertNamesStartWithVisible(markup, 2);
    assert.ok(
      markup.includes('aria-label="Test Two, 30 of 38 agree, compare"'),
    );
  });
});
