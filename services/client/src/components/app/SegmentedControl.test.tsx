/**
 * F-234 (F-202, #1012): a segment can carry a fuller spoken name than its
 * drawn label, so the vintage strip's "NV" reads "NV, non-vintage".
 */
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { SegmentedControl } = await import("./SegmentedControl");

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLElement;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

async function render() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      <SegmentedControl
        aria-label="Vintage"
        value="this"
        onValueChange={() => {}}
        options={[
          { value: "this", label: "2019" },
          { value: "other", label: "Other" },
          { value: "nv", label: "NV", ariaLabel: "NV, non-vintage" },
        ]}
      />,
    );
  });
}

describe("SegmentedControl per-option name (F-234)", () => {
  test("an option's ariaLabel names its segment; the label is still drawn", async () => {
    await render();
    const radios = [...container.querySelectorAll('[role="radio"]')];
    const nv = radios[2];
    assert.equal(nv?.getAttribute("aria-label"), "NV, non-vintage");
    assert.equal(nv?.textContent, "NV");
  });

  test("an option without one keeps its label as its name", async () => {
    await render();
    const first = container.querySelector('[role="radio"]');
    assert.equal(first?.hasAttribute("aria-label"), false);
    assert.equal(first?.textContent, "2019");
  });
});
