/**
 * F-146 / F-147: the rating editor opens on the saved score and note every
 * time, whatever happened since the page first drew it (an Add, a Remove
 * from ⋯, an abandoned edit), and Cancel throws the edit away.
 *
 * urql, the router, the stars input and the rich-text editor are stood in
 * for; the form is the real one.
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
let viewer = "me";
mock.module("@/lib/api/auth-client", () => ({
  useSession: () => ({ session: { user: { id: viewer } }, status: "ready" }),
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
const { gesture } = await import("@/lib/motion");

let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  writes.length = 0;
  viewer = "me";
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  window.sessionStorage.clear();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
type Review = { id: string; score: number; text: string | null } | null;
const render = async (myReview: Review) => {
  await act(async () => {
    root.render(<AddReview itemId="i-1" type="BEER" myReview={myReview} />);
    await settle();
  });
};
const button = (name: string) => {
  const found = [...document.querySelectorAll("button")].find(
    (b) =>
      b.textContent === name ||
      b.getAttribute("aria-label") === name ||
      // The note's button is named "Edit your note: " and the note.
      b.getAttribute("aria-label")?.startsWith(`${name}: `) === true,
  );
  assert.ok(found, `no ${name} button`);
  return found;
};
const click = async (name: string) => {
  await act(async () => {
    button(name).click();
    await settle();
  });
};
/** The editor stays for a quick second tap (RESILIENCE-19), then closes. */
const editorCloses = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, gesture.holdMs));
  });
const shownScore = () =>
  document.querySelector('[data-testid="stars"]')?.getAttribute("data-value");
const shownNote = () =>
  document.querySelector<HTMLTextAreaElement>('[data-testid="note"]')?.value;

const saved = { id: "r-1", score: 4, text: "Bright and bitter" };

describe("the rating editor (F-146)", () => {
  // RESILIENCE-19: closing at once moved the bottle row up under the finger,
  // and the second tap of a double tap opened it.
  test("a second tap on Save lands on Save, and saves once", async () => {
    await render(saved);
    await click("Change your rating");
    await click("Save");
    const still = document.querySelector<HTMLButtonElement>(
      'button[aria-busy="true"], button[disabled]',
    );
    assert.ok(still, "the editor closed under the finger");
    still.click();
    await editorCloses();
    assert.equal(writes.length, 1);
    assert.equal(shownScore(), undefined);
  });

  test("after Add, Edit note opens on the score and note just saved", async () => {
    await render(null);
    await click("Rate it");
    await click("pick 4");
    await click("Add");
    await editorCloses();
    // The refresh hands the page the review it just wrote.
    await render(saved);
    await click("Edit your note");
    assert.equal(shownScore(), "4");
    assert.equal(shownNote(), "Bright and bitter");
  });

  test("Change your rating opens on a review that arrived after the first draw", async () => {
    await render(null);
    await render(saved);
    await click("Change your rating");
    assert.equal(shownScore(), "4");
    assert.equal(shownNote(), "Bright and bitter");
  });

  test("after Remove my rating (from ⋯), the editor opens empty", async () => {
    await render(saved);
    await render(null);
    await click("Rate it");
    assert.equal(shownScore(), "");
    assert.equal(shownNote(), "");
  });

  test("Remove rating in the editor deletes the review by its id", async () => {
    await render(saved);
    await click("Change your rating");
    await click("Remove rating");
    assert.deepEqual(writes.at(-1), {
      itemId: "i-1",
      type: "BEER",
      reviewId: "r-1",
    });
  });
});

describe("what the editor says and carries", () => {
  test("a tapped star is chosen in the editor (ITEM-23)", async () => {
    await render(null);
    const stars = button("Rate it").querySelectorAll('[data-slot="star"]');
    await act(async () => {
      stars[3]
        ?.querySelector("svg")
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await settle();
    });
    assert.equal(shownScore(), "4");
    await click("Add");
    assert.deepEqual(writes.at(-1)?.input, {
      ...(writes.at(-1)?.input as object),
      score: 4,
    });
  });

  test("a tap on a rated item's stars opens on its own score", async () => {
    await render(saved);
    const stars =
      button("Change your rating").querySelectorAll('[data-slot="star"]');
    await act(async () => {
      stars[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await settle();
    });
    assert.equal(shownScore(), "4");
  });

  test("it says stars are needed until there are some (ITEM-24)", async () => {
    await render(null);
    await click("Add a note");
    assert.match(document.body.textContent ?? "", /Pick stars to save/);
    await click("pick 4");
    assert.doesNotMatch(document.body.textContent ?? "", /Pick stars to save/);
  });

  test("it says who can read the rating and note (PEOPLE-6)", async () => {
    await render(null);
    await click("Rate it");
    assert.match(
      document.body.textContent ?? "",
      /Everyone on Cellar Assistant can read this/,
    );
  });
});

describe("a save shows at once (polish § 4)", () => {
  test("Save closes on the new score before the page has re-read", async () => {
    await render(saved);
    await click("Change your rating");
    await click("pick 2");
    button("Save").focus();
    await click("Save");
    await editorCloses();
    // VD-7: Save went with the editor, so focus is on the saved rating.
    assert.equal(document.activeElement, button("Change your rating"));
    // No new `myReview` yet: the refresh runs in the background.
    assert.ok(button("Change your rating"));
    assert.equal(
      document.querySelector('[data-testid="your-rating"] .t-score')
        ?.textContent,
      "2.0",
    );
  });

  test("Remove rating shows Rate it at once, and the refreshed page takes over", async () => {
    await render(saved);
    await click("Change your rating");
    await click("Remove rating");
    assert.ok(button("Rate it"));
    // The page arrives with a review again (another tab, say): it wins.
    await render({ ...saved, score: 3 });
    assert.ok(button("Change your rating"));
  });
});

describe("Cancel (F-147)", () => {
  test("Cancel discards the changed score: reopening shows the saved one, and Save writes it", async () => {
    await render(saved);
    await click("Change your rating");
    await click("pick 2");
    assert.equal(shownScore(), "2");
    await click("Cancel");
    await click("Change your rating");
    assert.equal(shownScore(), "4");
    await click("Save");
    assert.deepEqual(writes.at(-1)?.input, {
      score: 4,
      text: "Bright and bitter",
    });
  });
});

describe("the note under the stars (ITM-52, H-42)", () => {
  test("a saved note is a quote that opens the editor, with no Edit note button", async () => {
    await render(saved);
    const quote = button("Edit your note");
    assert.equal(quote.textContent, "“Bright and bitter”");
    assert.ok(quote.querySelector(".t-quote"), "the note is set as t-quote");
    assert.ok(
      ![...document.querySelectorAll("button")].some(
        (b) => b.textContent === "Edit note",
      ),
    );
    await click("Edit your note");
    assert.equal(shownNote(), "Bright and bitter");
  });

  test("with no note, Add a note is offered and no quote is drawn", async () => {
    await render({ id: "r-1", score: 4, text: null });
    assert.ok(button("Add a note"));
    assert.equal(document.querySelector('[data-slot="review-note"]'), null);
  });
});

describe("R-279: a note left by Back", () => {
  const write = (words: string) =>
    act(async () => {
      const area = document.querySelector<HTMLTextAreaElement>(
        '[data-testid="note"]',
      );
      assert.ok(area);
      area.value = words;
      area.dispatchEvent(new Event("input", { bubbles: true }));
      await settle();
    });
  const leaveAndReturn = async (myReview: Review) => {
    await act(async () => root.unmount());
    const container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
    await render(myReview);
  };

  test("an unrated item's note is there again, and goes once saved", async () => {
    await render(null);
    await click("Add a note");
    await click("pick 2");
    await write("Smoky");
    await leaveAndReturn(null);
    assert.equal(shownNote(), undefined, "the editor stays closed");
    await click("Add a note");
    assert.equal(shownNote(), "Smoky");
    assert.equal(shownScore(), "2");
    await click("Add");
    await editorCloses();
    assert.equal(
      (writes[0]?.input as { text?: string } | undefined)?.text,
      "Smoky",
    );
    await leaveAndReturn(null);
    await click("Add a note");
    assert.equal(shownNote(), "");
  });

  test("R-571: stars given and not added are there again, with no words", async () => {
    await render(null);
    await click("Add a note");
    await click("pick 4");
    await leaveAndReturn(null);
    await click("Add a note");
    assert.equal(shownScore(), "4");
    assert.equal(shownNote(), "");
    await click("Cancel");
    await leaveAndReturn(null);
    await click("Add a note");
    assert.notEqual(shownScore(), "4");
  });

  test("an edit of a saved note too; Cancel throws it away", async () => {
    await render(saved);
    await click("Edit your note");
    await write("Bright, less bitter");
    await leaveAndReturn(saved);
    await click("Edit your note");
    assert.equal(shownNote(), "Bright, less bitter");
    await click("Cancel");
    await leaveAndReturn(saved);
    await click("Edit your note");
    assert.equal(shownNote(), saved.text);
  });

  test("nobody else is given it, nor another drink", async () => {
    await render(null);
    await click("Add a note");
    await write("Smoky");
    viewer = "you";
    await leaveAndReturn(null);
    await click("Add a note");
    assert.equal(shownNote(), "");
    viewer = "me";
    await act(async () => {
      root.render(<AddReview itemId="i-2" type="BEER" myReview={null} />);
      await settle();
    });
    await click("Add a note");
    assert.equal(shownNote(), "");
  });
});
