/**
 * R-318: a review changed elsewhere while the editor is open is not typed
 * here. Only what the person changed is kept as a draft, or sent over it.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/beers/i-1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Input = { score?: number; text?: string };
/** As JSON, since that is what is sent: an undefined field is not. */
const sent: Input[] = [];
let row = { score: 3, text: "Bright" };
mock.module("urql", () => ({
  useMutation: () => [
    {},
    async ({ input }: { input: Input }) => {
      const wire = JSON.parse(JSON.stringify(input)) as Input;
      sent.push(wire);
      row = { ...row, ...wire };
      const updateItemReview = { __typename: "ItemReview", id: "r-1", ...row };
      return { data: { updateItemReview } };
    },
  ],
}));
mock.module("@/lib/api/auth-client", () => ({
  useSession: () => ({ session: { user: { id: "me" } }, status: "ready" }),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));
mock.module("@/components/app/RatingInput", () => ({
  RatingInput: ({ onChange }: { onChange: (value: number) => void }) => (
    <button type="button" onClick={() => onChange(5)}>
      pick 5
    </button>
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
      defaultValue={initialText ?? ""}
      onInput={(event) => onChange(event.currentTarget.value)}
    />
  ),
}));
mock.module("../common/rich-text", () => ({
  plainTextFromRichText: (text: string) => text,
  richTextFromReviewText: (text: unknown) => text,
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { AddReview } = await import("./AddReview");
const { gesture } = await import("@/lib/motion");

let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  sent.length = 0;
  window.sessionStorage.clear();
  row = { score: 3, text: "Bright" };
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
/** The page as it reads the saved row now. */
const read = () =>
  act(async () => {
    root.render(
      <AddReview itemId="i-1" type="BEER" myReview={{ id: "r-1", ...row }} />,
    );
    await settle();
  });
const click = (name: string) =>
  act(async () => {
    const button = [...document.querySelectorAll("button")].find(
      (one) =>
        one.textContent === name ||
        one.getAttribute("aria-label")?.startsWith(name),
    );
    assert.ok(button, name);
    button.click();
    await settle();
  });
const write = (text: string) =>
  act(async () => {
    const note = document.querySelector("textarea");
    assert.ok(note);
    note.value = text;
    note.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
  });
const save = async () => {
  await click("Save");
  await act(() => new Promise((r) => setTimeout(r, gesture.holdMs)));
};
const drafts = () =>
  Object.entries({ ...window.sessionStorage })
    .filter(([key]) => key.startsWith("ca.draft:"))
    .map(([, value]) => JSON.parse(value) as Input);
const changedElsewhere = async () => {
  row = { score: 4, text: "Changed on the laptop" };
  await read();
};

test("a note changed elsewhere is no draft, and a new score does not put the old note back", async () => {
  await read();
  await click("Edit your note");
  await changedElsewhere();
  assert.deepEqual(drafts(), []);
  await click("pick 5");
  await save();
  assert.deepEqual(sent, [{ score: 5 }]);
  assert.deepEqual(row, { score: 5, text: "Changed on the laptop" });
});

test("a score changed elsewhere is neither kept with a typed note nor sent with it", async () => {
  await read();
  await click("Edit your note");
  await changedElsewhere();
  await write("Mine");
  assert.deepEqual(drafts(), [{ text: "Mine" }]);
  await save();
  assert.deepEqual(sent, [{ text: "Mine" }]);
  assert.deepEqual(row, { score: 4, text: "Mine" });
});

test("both changed here: both are kept and sent", async () => {
  await read();
  await click("Edit your note");
  await click("pick 5");
  await write("Mine");
  assert.deepEqual(drafts(), [{ score: 5, text: "Mine" }]);
  await changedElsewhere();
  await save();
  assert.deepEqual(sent, [{ score: 5, text: "Mine" }]);
});
