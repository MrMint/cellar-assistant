/** The Open switch and the kinds (All-bottles `open`, `open-kind`, A6, A7). */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/all" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { KindStrip, OpenSwitch } = await import("./KindStrip");

const NOUN = ["bottle", "bottles"] as const;
const KINDS = [
  { value: "BEER", label: "Beer", count: 1069 },
  { value: "WINE", label: "Wine", count: 0 },
] as const;

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const button = (name: string) => {
  const found = [...host.querySelectorAll("button")].find((b) =>
    b.getAttribute("aria-label")?.includes(name),
  );
  assert.ok(found, `a button named ${name}`);
  return found;
};

describe("KindStrip", () => {
  test("a kind lights, a second tap clears it, and All clears it", async () => {
    const asked: (string | null)[] = [];
    const draw = (value: "BEER" | "WINE" | null) =>
      act(async () =>
        root.render(
          <KindStrip
            all={1069}
            kinds={KINDS}
            value={value}
            noun={NOUN}
            onChange={(kind) => asked.push(kind)}
          />,
        ),
      );
    await draw(null);
    assert.equal(button("All").getAttribute("aria-pressed"), "true");
    await act(async () => button("All").click());
    await act(async () => button("Beer").click());
    await draw("BEER");
    await act(async () => button("Beer").click());
    await act(async () => button("All").click());
    assert.deepEqual(asked, ["BEER", null, null]);
  });

  test("a kind at 0 keeps its place, quieter, and can still be chosen", async () => {
    const asked: (string | null)[] = [];
    await act(async () =>
      root.render(
        <KindStrip
          all={1069}
          kinds={KINDS}
          value={null}
          noun={NOUN}
          onChange={(kind) => asked.push(kind)}
        />,
      ),
    );
    assert.equal(
      button("Beer").getAttribute("aria-label"),
      "1,069 Beer, bottles",
    );
    const wine = button("0 Wine, bottles");
    assert.equal(wine.disabled, false);
    assert.match(wine.className, /text-ink-3/);
    await act(async () => wine.click());
    assert.deepEqual(asked, ["WINE"]);
  });
});

test("Open is a switch: pressed says so, and a tap turns it over", async () => {
  const asked: boolean[] = [];
  const draw = (on: boolean) =>
    act(async () =>
      root.render(
        <OpenSwitch
          on={on}
          count={1}
          noun={NOUN}
          onChange={(next) => asked.push(next)}
        />,
      ),
    );
  await draw(false);
  assert.equal(button("Open, 1 bottle").getAttribute("aria-pressed"), "false");
  assert.equal(host.querySelector("svg"), null);
  await act(async () => button("Open").click());
  await draw(true);
  assert.equal(button("Open").getAttribute("aria-pressed"), "true");
  assert.ok(host.querySelector("svg"), "the box is ticked");
  await act(async () => button("Open").click());
  assert.deepEqual(asked, [true, false]);
});

test("each is named by the words it shows, in their order (R-564)", async () => {
  await act(async () =>
    root.render(
      <>
        <OpenSwitch on={false} count={2} noun={NOUN} onChange={() => {}} />
        <KindStrip
          all={1069}
          kinds={KINDS}
          value={null}
          noun={NOUN}
          onChange={() => {}}
        />
      </>,
    ),
  );
  const words = (text: string) =>
    text
      .toLowerCase()
      .split(/[^a-z0-9,]+|, /)
      .filter(Boolean)
      .join(" ");
  for (const one of host.querySelectorAll("button")) {
    const drawn = [...one.querySelectorAll("span:not([aria-hidden])")]
      .map((span) => span.textContent ?? "")
      .join(" ");
    const name = one.getAttribute("aria-label") ?? "";
    assert.ok(words(name).startsWith(words(drawn)), `${name}: ${drawn}`);
  }
});
