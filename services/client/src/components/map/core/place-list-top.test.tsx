/**
 * W2-P4 (FR-3): a move puts the In view list back at its top, so page 1 is
 * what the person sees and the list's end is out of reach until they scroll
 * (left deep, every later page loaded with no scroll at all).
 */
import { describe, expect, it } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof document === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/map" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { useTopOnNewView } = await import("./PlaceList");

function List({ viewKey }: { viewKey: string | null }) {
  const ref = useTopOnNewView<HTMLUListElement>(viewKey);
  return <ul ref={ref} />;
}

describe("useTopOnNewView (W2-P4)", () => {
  it("scrolls the list's scroller to the top on a new view, and only then", async () => {
    const scroller = document.createElement("div");
    scroller.style.overflowY = "auto";
    document.body.appendChild(scroller);
    const root = createRoot(scroller);
    await act(async () => root.render(<List viewKey="milwaukee z12" />));
    scroller.scrollTop = 23_277;
    await act(async () => root.render(<List viewKey="milwaukee z12" />));
    expect(scroller.scrollTop).toBe(23_277);
    await act(async () => root.render(<List viewKey="chicago z9" />));
    expect(scroller.scrollTop).toBe(0);
    await act(async () => root.unmount());
  });
});
