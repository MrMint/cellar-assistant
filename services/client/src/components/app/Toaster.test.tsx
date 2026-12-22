/**
 * H-37: a toast's second line reads on the toast. The toast is dark in both
 * themes, so its words take the toast's own ink, never the page's; that ink
 * on that fill is held to 4.5:1 by `lib/dev-checks/palette-contrast.test.ts`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { toast } = await import("sonner");
const { Toaster } = await import("./Toaster");

test("the description is drawn in the toast's ink", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<Toaster />));
  await act(async () => {
    toast("Saved", { description: "In your cellar" });
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  const line = document.querySelector("[data-description]");
  assert.equal(line?.textContent, "In your cellar");
  assert.match(line?.className ?? "", /!text-toast-ink/);
  assert.doesNotMatch(line?.className ?? "", /text-ink-2/);
  await act(async () => root.unmount());
});
