/**
 * F-43 (FR-5): Remove rating in the editor takes the stars and note at
 * once, so it gets an Undo toast that writes the same review back.
 * F-48: "Add a note" starts on the gutter, not 10 px into it.
 *
 * urql, the router, notify, the stars input and the rich-text editor are
 * stood in for; the form is the real one.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/beers/i-1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const writes: { input?: unknown; reviewId?: string }[] = [];
mock.module("urql", () => ({
  useMutation: () => [
    {},
    async (variables: {
      input?: { score?: number; text?: string };
      reviewId?: string;
    }) => {
      writes.push(variables);
      // The saved row echoes what was written, as the API's does.
      const row = {
        __typename: "ItemReview",
        id: "r-1",
        score: variables.input?.score,
        text: variables.input?.text ?? null,
      };
      return {
        data: {
          addItemReview: row,
          updateItemReview: row,
          deleteItemReview: { __typename: "DeletedItemReview", id: "r-1" },
        },
      };
    },
  ],
}));
type Toast = { message: string; undo?: () => void };
const toasts: Toast[] = [];
mock.module("@/components/app/notify", () => ({
  notify: (message: string, options: { undo?: () => void } = {}) => {
    toasts.push({ message, undo: options.undo });
  },
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));
// The stars: shows its value, and a button per score to pick it.
mock.module("@/components/app/RatingInput", () => ({
  RatingInput: ({
    value,
    onChange,
  }: {
    value: number | null | undefined;
    onChange: (value: number) => void;
  }) => (
    <div data-testid="stars" data-value={value ?? ""}>
      {[2, 4].map((n) => (
        <button key={n} type="button" onClick={() => onChange(n)}>
          {`pick ${n}`}
        </button>
      ))}
    </div>
  ),
}));
mock.module("../common/RichTextEditor", () => ({
  RichTextEditor: ({
    initialText,
    onChange,
  }: {
    initialText?: string;
    onChange: (text: string) => void;
  }) => (
    <textarea
      data-testid="note"
      defaultValue={initialText ?? ""}
      onInput={(e) => onChange((e.target as HTMLTextAreaElement).value)}
    />
  ),
}));
mock.module("../common/rich-text", () => ({
  plainTextFromRichText: (text: string) => text,
  richTextFromReviewText: (text: unknown) =>
    typeof text === "string" ? text : null,
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { AddReview } = await import("./AddReview");

let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  writes.length = 0;
  toasts.length = 0;
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
type Review = { id: string; score: number; text: string | null } | null;
const render = async (myReview: Review) => {
  await act(async () => {
    root.render(<AddReview itemId="i-1" type="BEER" myReview={myReview} />);
    await settle();
  });
};
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (b) =>
      b.textContent === name ||
      b.getAttribute("aria-label") === name ||
      // The note's button is named "Edit your note: " and the note.
      b.getAttribute("aria-label")?.startsWith(`${name}: `) === true,
  );
const click = async (name: string) => {
  const found = button(name);
  assert.ok(found, `no ${name} button`);
  await act(async () => {
    found.click();
    await settle();
  });
};

const saved = { id: "r-1", score: 4, text: "Bright and bitter" };

describe("Remove rating gets Undo (F-43, FR-5)", () => {
  test("removing says so with an Undo, and Undo writes the same review back", async () => {
    await render(saved);
    await click("Change your rating");
    await click("Remove rating");
    assert.deepEqual(writes.at(-1), {
      itemId: "i-1",
      type: "BEER",
      reviewId: "r-1",
    });
    const toast = toasts.find((t) => t.message === "Rating removed");
    assert.ok(toast?.undo, "no Undo on the removal");
    assert.ok(button("Rate it"));

    // The refresh lands first: the page now holds no review.
    await render(null);
    await act(async () => {
      toast.undo?.();
      await settle();
    });
    assert.deepEqual(writes.at(-1), {
      itemId: "i-1",
      type: "BEER",
      input: { reviewId: "r-1", score: 4, text: "Bright and bitter" },
    });
    // The stars and the note are back at once, before the page re-reads.
    assert.ok(button("Change your rating"));
    assert.ok(button("Edit your note"));
  });
});

describe("Add a note sits on the gutter (F-48)", () => {
  test("the outlined button is not pulled left of the stars", async () => {
    await render({ ...saved, text: null });
    const add = button("Add a note");
    assert.ok(add, "no Add a note");
    assert.doesNotMatch(add.className, /(^|\s)-m[lx]-/);
  });
});
