/**
 * The "Check in" sheet and its form in a DOM (happy-dom), X02 / RA-14.
 *
 * What a person does with it: types a note and, once it sits still, sees the
 * flavours the note names as **suggested** chips (the AI's mark, dashed) that
 * do nothing until tapped; a tap makes one a tag of theirs; "Not these" hides
 * them; tags typed by hand are normalised; friends toggle for "Who with".
 * The sheet reads "Check in" and keeps a closed draft until it is sent or
 * cleared (RSH-18).
 * The suggestion is answered by an `ssrExchange` keyed on the exact document
 * and variables the form sends, so a change in what it asks fails here.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/wines/w1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const React = await import("react");
const { act, useState } = React;
const { createRoot } = await import("react-dom/client");
const { Client, Provider, createRequest, ssrExchange } = await import("urql");
const { mapExchange } = await import("urql");
const { LogDrinkForm, LogDrinkSheet } = await import("./LogDrinkSheet");
const { EMPTY_DRAFT } = await import("./log-draft");
const { SuggestFlavourTagsMutation } = await import("./queries");

const NOTE = "Dark cherries and a little smoke";
const LOG_ID = "11111111-1111-4111-8111-111111111111";

const answering = (suggestions: { tag: string; evidence: string }[]) => {
  const { key } = createRequest(SuggestFlavourTagsMutation, {
    logId: LOG_ID,
    note: NOTE,
    itemType: "WINE",
    existing: [],
  });
  return new Client({
    url: "http://test.invalid/graphql",
    exchanges: [
      ssrExchange({
        isClient: true,
        initialState: {
          [key]: {
            data: JSON.stringify({
              suggestFlavourTags: {
                __typename: "FlavourTagSuggestionsPayload",
                abstained: suggestions.length === 0,
                suggestions: {
                  __typename: "FlavourTagSuggestionConnection",
                  edges: suggestions.map((node) => ({
                    __typename: "FlavourTagSuggestionEdge",
                    node: { __typename: "FlavourTagSuggestion", ...node },
                  })),
                },
              },
            }),
          },
        },
      }),
    ],
  });
};

function Harness() {
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  return (
    <LogDrinkForm
      draft={draft}
      onChange={setDraft}
      subject={{ itemType: "WINE", itemId: "w1", itemName: "Barolo" }}
      logId={LOG_ID}
      allowCompanions
      friends={[{ id: "f1", displayName: "Sam", avatarUrl: null }]}
      initialPhotoUrl={null}
      error={null}
    />
  );
}

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const flush = async (ms = 0) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
};

const mount = async (client: InstanceType<typeof Client>) => {
  await act(async () =>
    root.render(
      <Provider value={client}>
        <Harness />
      </Provider>,
    ),
  );
};

/** Types into a controlled field the way a browser does. */
const typeInto = async (
  element: HTMLTextAreaElement | HTMLInputElement,
  value: string,
) => {
  const proto =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const button = (name: string | RegExp) =>
  [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
    typeof name === "string"
      ? (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name
      : name.test(b.getAttribute("aria-label") ?? b.textContent ?? ""),
  );

const yourTags = () =>
  [
    ...container.querySelectorAll(
      '[aria-label="Your flavors"] [data-slot="flavour-tag"]',
    ),
  ].map((chip) => chip.textContent?.trim());

describe("LogDrinkForm", () => {
  test("opens on the glass's score, with the pickers closed", async () => {
    await mount(answering([]));
    assert.ok(container.querySelector('[role="radiogroup"]'));
    const who = button(/^Who: Just me$/);
    assert.ok(who, "Who holds 'Just me' until a friend is added");
    assert.equal(who.getAttribute("aria-expanded"), "false");
    assert.equal(button(/Sam$/), undefined, "Who's picker opens on a tap");
    assert.ok(button(/^When: Now$/));
  });

  test("from md the pickers carry the board's rows: label left, value right", async () => {
    await mount(answering([]));
    const rows = [
      ...container.querySelectorAll('[data-slot="log-pickers"] > button'),
    ].map((row) =>
      [...row.querySelectorAll("span.hidden")].map((span) =>
        span.textContent?.trim(),
      ),
    );
    assert.deepEqual(rows, [
      ["With", "Just me"],
      ["When", "Now"],
      ["Where", "Add a place"],
      ["Photo", "Add one"],
    ]);
  });

  test("a still note brings suggested chips; a tap makes one a tag", async () => {
    await mount(
      answering([
        { tag: "cherry", evidence: "Dark cherries" },
        { tag: "smoky", evidence: "a little smoke" },
      ]),
    );
    const note = container.querySelector("textarea");
    assert.ok(note);
    await typeInto(note, NOTE);
    // Nothing is asked while the note is still moving.
    assert.equal(button(/^Add cherry/), undefined);
    await flush(1300);

    const marked = container.querySelector('[data-ai-draft="suggested"]');
    assert.ok(marked, "the suggestions carry the AI's suggested mark");
    assert.match(marked.textContent ?? "", /Suggested/);
    const cherry = button(/^Add cherry/);
    assert.ok(cherry, "a chip per suggestion, naming its evidence");
    assert.match(cherry.getAttribute("aria-label") ?? "", /Dark cherries/);
    assert.deepEqual(yourTags(), [], "nothing is applied before a tap");

    await act(async () => cherry.click());
    assert.deepEqual(yourTags(), ["cherry"]);
    assert.equal(button(/^Add cherry/), undefined, "a taken chip goes");
    assert.ok(button(/^Add smoky/));

    await act(async () => button("Not these")?.click());
    assert.equal(button(/^Add smoky/), undefined);
    assert.equal(container.querySelector('[data-ai-draft="suggested"]'), null);
  });

  test("a note that names no flavour shows no chips", async () => {
    await mount(answering([]));
    const note = container.querySelector("textarea");
    assert.ok(note);
    await typeInto(note, NOTE);
    await flush(1300);
    assert.equal(container.querySelector('[data-ai-draft="suggested"]'), null);
  });

  test("a suggestion with no quote names no source (H-4)", async () => {
    await mount(
      answering([
        { tag: "cherry", evidence: "" },
        { tag: "smoky", evidence: "   " },
      ]),
    );
    const note = container.querySelector("textarea");
    assert.ok(note);
    await typeInto(note, NOTE);
    await flush(1300);
    assert.equal(
      button(/^Add cherry/)?.getAttribute("aria-label"),
      "Add cherry",
    );
    assert.equal(button(/^Add smoky/)?.getAttribute("aria-label"), "Add smoky");
    for (const chip of container.querySelectorAll(
      '[data-slot="suggested-tag"]',
    )) {
      assert.doesNotMatch(chip.getAttribute("aria-label") ?? "", /\(from/);
    }
  });

  test("the copy says flavor, the US spelling (N23)", async () => {
    await mount(answering([]));
    await act(async () => button("Add flavor")?.click());
    const words = [
      container.textContent ?? "",
      ...[...container.querySelectorAll("[aria-label], [placeholder]")].flatMap(
        (element) => [
          element.getAttribute("aria-label") ?? "",
          element.getAttribute("placeholder") ?? "",
        ],
      ),
    ].join(" ");
    assert.doesNotMatch(words, /flavour/i);
    assert.ok(container.querySelector('[aria-label="Your flavors"]'));
    assert.ok(container.querySelector('input[placeholder="A flavor"]'));
  });

  test("no labels and no hint: a note that asks, and an Add flavor chip (ITM-71)", async () => {
    await mount(answering([]));
    const text = container.textContent ?? "";
    assert.doesNotMatch(text, /Tasting note|Flavour tags|Tap or slide/);
    const note = container.querySelector("textarea");
    assert.equal(note?.getAttribute("aria-label"), "Tasting note");
    assert.equal(note?.getAttribute("placeholder"), "What did you notice?");
    assert.ok(button("Add flavor"), "the chip that adds a flavour");
    assert.equal(
      container.querySelector('input[aria-label="Add flavor"]'),
      null,
      "no text field until the chip is tapped",
    );
  });

  test("tags typed by hand are normalised, and removable", async () => {
    await mount(answering([]));
    await act(async () => button("Add flavor")?.click());
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Add flavor"]',
    );
    assert.ok(input);
    await typeInto(input, "  Dry   Finish ");
    await act(async () => {
      input.form?.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });
    assert.deepEqual(yourTags(), ["dry finish"]);
    await act(async () => button("Remove dry finish")?.click());
    assert.deepEqual(yourTags(), []);
  });

  test("Who with toggles a friend and says what it does", async () => {
    await mount(answering([]));
    await act(async () => button(/^Who:/)?.click());
    const sam = button(/Sam$/);
    assert.ok(sam);
    assert.equal(sam.getAttribute("aria-pressed"), "false");
    await act(async () => sam.click());
    assert.equal(button(/Sam$/)?.getAttribute("aria-pressed"), "true");
    assert.match(container.textContent ?? "", /their own log/);
    assert.ok(button(/^Who: With 1$/), "the button says who came");
  });
});

describe("LogDrinkSheet", () => {
  test("Edit opens on the entry's own note and does not ask the model about it", async () => {
    const asked: string[] = [];
    const client = new Client({
      url: "http://test.invalid/graphql",
      exchanges: [
        mapExchange({
          onOperation(operation) {
            for (const definition of operation.query.definitions) {
              if (definition.kind === "OperationDefinition") {
                asked.push(definition.name?.value ?? "?");
              }
            }
          },
        }),
        ssrExchange({ isClient: true, initialState: {} }),
      ],
    });
    // "Your log" mounts one sheet, closed, in "new" mode, and an entry's ⋯ →
    // Edit switches it to "edit" and opens it in the same update.
    const sheet = (open: boolean, edit: boolean) => (
      <Provider value={client}>
        <LogDrinkSheet
          open={open}
          onOpenChange={() => {}}
          subject={{ itemType: "WINE", itemId: "w1", itemName: "Barolo" }}
          mode={
            edit
              ? {
                  kind: "edit",
                  entryId: LOG_ID,
                  initial: { ...EMPTY_DRAFT, note: NOTE, tags: ["cherry"] },
                }
              : { kind: "new" }
          }
        />
      </Provider>
    );
    await act(async () => root.render(sheet(false, false)));
    await act(async () => root.render(sheet(true, true)));
    await flush(1300);
    const note = document.querySelector("textarea");
    assert.equal(note?.value, NOTE, "the form opens on the entry, not a blank");
    assert.deepEqual(
      asked.filter((name) => name === "SuggestFlavourTags"),
      [],
      "an untouched note is not sent to the model again",
    );
  });
});

describe("Check in sheet", () => {
  const client = () =>
    new Client({
      url: "http://test.invalid/graphql",
      exchanges: [ssrExchange({ isClient: true, initialState: {} })],
    });
  const inDoc = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name,
    );
  const sheet = (c: InstanceType<typeof Client>, open: boolean) => (
    <Provider value={c}>
      <LogDrinkSheet
        open={open}
        onOpenChange={() => {}}
        subject={{ itemType: "WINE", itemId: "w1", itemName: "Barolo" }}
      />
    </Provider>
  );

  test("is titled Check in and sends with Check in (ITM-70)", async () => {
    const c = client();
    await act(async () => root.render(sheet(c, true)));
    await flush(20);
    const dialog = document.querySelector('[role="dialog"]');
    assert.ok(dialog);
    assert.match(dialog.textContent ?? "", /Check in/);
    assert.doesNotMatch(dialog.textContent ?? "", /Log a drink|Log it/);
    assert.ok(inDoc("Check in"), "its one action is Check in");
    assert.equal(inDoc("Clear all"), undefined, "nothing to clear yet");
  });

  test("a closed sheet keeps its draft until Clear (RSH-18)", async () => {
    const c = client();
    await act(async () => root.render(sheet(c, true)));
    await flush(20);
    const note = document.querySelector("textarea");
    assert.ok(note);
    await typeInto(note, "Softer than the last one");
    await act(async () => root.render(sheet(c, false)));
    await flush(20);
    await act(async () => root.render(sheet(c, true)));
    await flush(20);
    assert.equal(
      document.querySelector("textarea")?.value,
      "Softer than the last one",
      "reopened on the draft",
    );
    const clear = inDoc("Clear all");
    assert.ok(clear, "a kept draft offers Clear");
    assert.ok(
      clear.closest('[data-slot="rating-input"]'),
      "R-493: on the stars' line, not in a row of its own",
    );
    await act(async () => clear.click());
    assert.equal(document.querySelector("textarea")?.value, "");
    assert.equal(inDoc("Clear all"), undefined);
  });
});
