/**
 * F-5 (FR-2): a scan stuck reading says "Couldn't read this menu" with Retry
 * as its one solid button (a fresh photo on this place) and Delete beside it.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/map/scans/s1",
  useSearchParams: () => new URLSearchParams(),
}));

const { MatchedStatus, NoDrinks, ScanStuck, undoLineChoice } =
  await import("./MenuScanResults");
const { menuItemFrom } = await import("@/components/map/adapter");

describe("NoDrinks (CAPTURE-32)", () => {
  test("offers another photo, at the same place", () => {
    const html = renderToStaticMarkup(
      <NoDrinks place={{ id: "p1" }} unfiled={false} />,
    );
    assert.match(
      html,
      /<a[^>]*href="\/add\?mode=menu&amp;place=p1"[^>]*>Scan again<\/a>/,
    );
  });
});

describe("MatchedStatus (MAP-29)", () => {
  const line = (yourScore: number | null) =>
    menuItemFrom({
      id: "11111111-1111-4111-8111-111111111111",
      name: "PLINY THE ELDER",
      detectedItemType: "beer",
      canCorrectMatch: false,
      matchedItem: null,
      forYou: {
        yourScore,
        friendsWhoLovedNames: [],
        friendsWhoLovedCount: 0,
        cellar: null,
        likeYouRated: null,
      },
    });

  test("a row says why it is for you, not only that it matched", () => {
    const html = renderToStaticMarkup(
      <MatchedStatus line={line(4.5)} name="Pliny the Elder" />,
    );
    assert.match(html, /You rated 4\.5/);
    assert.doesNotMatch(html, /Matched/);
  });

  test("another name is still shown beside the reason", () => {
    const html = renderToStaticMarkup(
      <MatchedStatus line={line(4.5)} name="Pliny 2024" href="/beers/b1" />,
    );
    assert.match(html, /You rated 4\.5/);
    assert.match(html, /Pliny 2024/);
  });

  test("with no reason it says Matched", () => {
    const html = renderToStaticMarkup(
      <MatchedStatus line={line(null)} name="Pliny the Elder" />,
    );
    assert.match(html, /Matched/);
  });
});

describe("ScanStuck (F-5)", () => {
  test("names the failure, and offers Retry and Delete", () => {
    const html = renderToStaticMarkup(
      <ScanStuck place={{ id: "p1" }} onDelete={() => {}} />,
    );
    assert.match(html, /Couldn(&#x27;|')t read this menu/);
    const retry = /<a[^>]*>Retake<\/a>/.exec(html)?.[0] ?? "";
    assert.match(retry, /data-variant="default"/);
    assert.match(retry, /href="\/add\?mode=menu&amp;place=p1"/);
    const del = /<button[^>]*>Delete scan<\/button>/.exec(html)?.[0] ?? "";
    assert.match(del, /data-variant="outline"/);
  });
});

describe("undoLineChoice (F-76)", () => {
  type Said = { message: string; opts: Record<string, unknown> };
  const run = async (answer: string | null) => {
    const said: Said[] = [];
    const calls: string[] = [];
    await undoLineChoice({
      reset: async () => answer,
      revert: () => calls.push("revert"),
      done: () => calls.push("done"),
      retry: () => calls.push("retry"),
      say: ((message: string, opts: Record<string, unknown> = {}) => {
        said.push({ message, opts });
        return 1;
      }) as never,
    });
    return { said, calls };
  };

  test("a refused reset keeps the choice and offers Undo again, in the refusal's words", async () => {
    const words =
      "This line’s last choice is still being saved. Try again in a moment.";
    const { said, calls } = await run(words);
    assert.deepEqual(calls, ["revert"]);
    assert.equal(said.length, 1);
    assert.equal(said[0]?.opts.description, words);
    assert.equal(said[0]?.opts.actionLabel, "Try again");
    const again = said[0]?.opts.undo as (() => void) | undefined;
    assert.ok(again, "the toast offers the Undo again");
    again();
    assert.deepEqual(calls, ["revert", "retry"]);
  });

  test("a reset that holds says nothing more and re-reads", async () => {
    const { said, calls } = await run(null);
    assert.deepEqual(calls, ["done"]);
    assert.equal(said.length, 0);
  });
});
