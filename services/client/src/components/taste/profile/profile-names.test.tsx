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

// One pass over every entity, so a decoded "&" is never decoded again.
const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&quot;": '"',
  "&#x27;": "'",
  "&lt;": "<",
  "&gt;": ">",
};
const decode = (text: string): string =>
  text.replace(/&(?:amp|quot|#x27|lt|gt);/g, (e) => ENTITIES[e] ?? e);

/** Visible text: everything outside tags, removed until none is left. */
const stripTags = (html: string): string => {
  let out = html;
  for (let prev = ""; prev !== out; ) {
    prev = out;
    out = out.replace(/<[^<>]*>/g, "");
  }
  return out.replace(/[<>]/g, "");
};

const tokens = (text: string): string[] =>
  decode(text)
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t !== "");

/** Each `<a>`'s aria-label and its visible text, joined as axe joins it. */
const links = (markup: string): { name: string; visible: string }[] =>
  [...markup.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    name: /aria-label="([^"]*)"/.exec(m[1] ?? "")?.[1] ?? "",
    visible: stripTags(m[2] ?? ""),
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
