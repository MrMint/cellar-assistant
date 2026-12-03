/**
 * The live light meter: dark after two dark samples in a row, off (and back
 * to light) whenever it is not active. Real timers at a 5 ms interval.
 */
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { FramePixels } from "@/lib/camera/frame-quality";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { useLightMeter } = await import("./useLightMeter");

const flat = (luma: number): FramePixels => ({
  data: new Uint8ClampedArray(4 * 4 * 4).fill(luma),
  width: 4,
  height: 4,
});

let luma = 20;
let sampled = 0;
const sampleFrame = () => {
  sampled += 1;
  return flat(luma);
};
let seen: boolean | null = null;
function Probe({ active }: { active: boolean }) {
  seen = useLightMeter({ sampleFrame, active, intervalMs: 5 });
  return null;
}

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

after(async () => {
  await GlobalRegistrator.unregister();
});

describe("useLightMeter", () => {
  test("turns dark on a dark picture, back on a light one, off when inactive", async () => {
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(<Probe active />));
    assert.equal(seen, false);
    await wait(60);
    assert.equal(seen, true);

    luma = 120;
    await wait(60);
    assert.equal(seen, false);

    luma = 20;
    await wait(60);
    assert.equal(seen, true);
    await act(async () => root.render(<Probe active={false} />));
    assert.equal(seen, false, "inactive is never dark");
    const before = sampled;
    await wait(40);
    assert.equal(sampled, before, "inactive does not sample");
    await act(async () => root.unmount());
  });
});
