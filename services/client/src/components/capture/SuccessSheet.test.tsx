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
const said = async (props: { added: number; alreadyIn: number }) => {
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
});
