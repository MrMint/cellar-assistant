/** START-11: a choice is 44 px tall wherever a finger may tap it. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Select, SelectContent, SelectItem, SelectTrigger } =
  await import("./select");

test("options have a 44 px minimum on touch and on narrow screens", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <Select open>
        <SelectTrigger />
        <SelectContent position="popper">
          <SelectItem value="red">Red</SelectItem>
        </SelectContent>
      </Select>,
    ),
  );
  const option = document.querySelector('[role="option"]');
  assert.match(option?.className ?? "", /pointer-coarse:min-h-11/);
  assert.match(option?.className ?? "", /max-md:min-h-11/);
  await act(async () => root.unmount());
});
