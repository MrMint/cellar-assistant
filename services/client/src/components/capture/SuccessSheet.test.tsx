/** What +1 says of bottles an earlier add had put in already (YA-3). */
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { SuccessSheet } = await import("./SuccessSheet");

let root: ReturnType<typeof createRoot> | undefined;
const said = async (
  props: Partial<Parameters<typeof SuccessSheet>[0]> & { added: number },
) => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(
      <SuccessSheet
        open
        itemType="WINE"
        itemName="Tempier"
        cellarName="Home Cellar"
        owned={3}
        onSnapAnother={() => {}}
        onDone={() => {}}
        {...props}
      />,
    ),
  );
  return document.body.textContent ?? "";
};

afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.innerHTML = "";
});

describe("SuccessSheet", () => {
  test("bottles just added are counted", async () => {
    const words = await said({ added: 3, alreadyIn: 0 });
    assert.match(words, /3 bottles added/);
    assert.doesNotMatch(words, /there now/);
  });

  test("more of it there than this add put in: how many there are now", async () => {
    assert.match(
      await said({ added: 2, alreadyIn: 0 }),
      /2 bottles added.*In Home Cellar · 3 there now/,
    );
  });

  test("YA-3: bottles in already are not claimed as added", async () => {
    const words = await said({ added: 3, alreadyIn: 3 });
    assert.doesNotMatch(words, /bottles? added/);
    assert.match(
      words,
      /3 bottles were in Home Cellar already\. Nothing more was added\./,
    );
  });

  test("YA-3: some were in: only the new ones are counted", async () => {
    const words = await said({ added: 3, alreadyIn: 2 });
    assert.match(words, /1 bottle added/);
    assert.match(words, /2 of them were in already/);
  });

  const press = async (name: RegExp) => {
    const found = [...document.querySelectorAll("button")].find((b) =>
      name.test(b.getAttribute("aria-label") ?? b.textContent ?? ""),
    );
    assert.ok(found, String(name));
    await act(async () => found.click());
    return found;
  };
  const words = () => document.body.textContent ?? "";

  test("Make it 6: the title changes only once it is written", async () => {
    const asked: number[] = [];
    await said({
      added: 1,
      onUndo: () => {},
      onMakeIt: async (count) => {
        asked.push(count);
        return null;
      },
    });
    await press(/^6 bottles$/);
    assert.match(words(), /1 bottle added/);
    await press(/^Make it 6 bottles$/);
    assert.deepEqual(asked, [6]);
  });

  test("Make it 1, refused because some were poured: it says so, and 6 are still in", async () => {
    const why = "Some were poured or moved. Can’t take out that many.";
    await said({ added: 6, onMakeIt: async () => why });
    await press(/^One fewer$/);
    await press(/^Make it 5 bottles$/);
    assert.match(words(), /Some were poured or moved/);
    assert.match(words(), /6 bottles added/);
    await press(/^Cancel$/);
    assert.doesNotMatch(words(), /Some were poured/);
    assert.ok(
      [...document.querySelectorAll("button")].some((b) =>
        /^View bottle$/.test(b.textContent ?? ""),
      ),
    );
  });

  test("no cellar: no number to change", async () => {
    await said({
      added: 1,
      cellarName: undefined,
      onMakeIt: async () => null,
    });
    assert.equal(document.querySelector("fieldset"), null);
    assert.match(words(), /Added to the catalog/);
  });
});
