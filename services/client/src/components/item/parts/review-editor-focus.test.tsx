/**
 * F-82 (W-b-13): R, or a press on the stars, opens the rating editor with
 * focus on its stars (the checked one, else the first), not on <body>. The
 * editor only ever opens from a press or a key, never on mount or scroll.
 *
 * urql, the router and the rich-text editor are stood in for; the stars
 * are plain radios, as `RatingInput` draws them.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/beers/i-1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("urql", () => ({
  useMutation: () => [{}, async () => ({ data: {} })],
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));
mock.module("@/components/app/RatingInput", () => ({
  RatingInput: ({ value }: { value: number | null | undefined }) => (
    <div role="radiogroup">
      {[1, 2, 3].map((n) => (
        <input
          key={n}
          type="radio"
          name="stars"
          value={n}
          data-star={n}
          checked={value === n}
          onChange={() => {}}
        />
      ))}
    </div>
  ),
}));
mock.module("@/components/common/RichTextEditor", () => ({
  RichTextEditor: () => <textarea data-testid="note" />,
}));
mock.module("@/components/common/rich-text", () => ({
  plainTextFromRichText: (text: string) => text,
  richTextFromReviewText: (text: unknown) =>
    typeof text === "string" ? text : null,
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { AddReview } = await import("@/components/review/AddReview");
const { pressItemKey } = await import("./ItemPageKeys");

let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
type Review = { id: string; score: number; text: string | null } | null;
const render = async (myReview: Review) => {
  await act(async () => {
    root.render(
      <AddReview
        itemId="i-1"
        type="BEER"
        name="Pale ale"
        myReview={myReview}
      />,
    );
    await settle();
  });
};
const press = async (key: string) => {
  let pressed = false;
  await act(async () => {
    pressed = pressItemKey(document, key);
    await settle();
  });
  return pressed;
};
const focusedStar = () =>
  (document.activeElement as HTMLElement | null)?.dataset.star;

describe("the rating editor's focus (F-82)", () => {
  test("R opens the editor on its first star when there is no rating", async () => {
    await render(null);
    assert.equal(await press("r"), true);
    assert.equal(focusedStar(), "1");
  });

  test("R opens the editor on the saved star", async () => {
    await render({ id: "r-1", score: 2, text: null });
    assert.equal(await press("r"), true);
    assert.equal(focusedStar(), "2");
  });

  test("R again, with the editor open, keeps focus on the stars and saves nothing", async () => {
    await render({ id: "r-1", score: 2, text: null });
    await press("r");
    assert.equal(await press("r"), true);
    assert.equal(focusedStar(), "2");
    assert.ok(
      [...document.querySelectorAll("button")].some(
        (b) => b.textContent === "Save",
      ),
      "the editor is still open",
    );
  });

  test("closing it moves focus to the rating that takes its place (VD-7)", async () => {
    await render({ id: "r-1", score: 2, text: null });
    await press("r");
    const cancel = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "Cancel",
    );
    await act(async () => {
      cancel?.focus();
      cancel?.click();
      await settle();
    });
    assert.equal(document.querySelector('[role="radiogroup"]'), null);
    assert.equal(
      document.activeElement?.getAttribute("aria-label"),
      "Your rating for Pale ale, 2.0, change it",
    );
  });

  test("the editor does not open, or take focus, on its own", async () => {
    await render({ id: "r-1", score: 2, text: null });
    assert.equal(focusedStar(), undefined);
    assert.equal(document.querySelector('[role="radiogroup"]'), null);
  });
});
