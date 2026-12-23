/** How many (Capture-Quantity): 6 and 12, the stepper and the field. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, prefetch: () => {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const { act, useState } = await import("react");
const { createRoot } = await import("react-dom/client");

const { CountRow } = await import("./CountRow");
type CountRowProps = import("./CountRow").CountRowProps;

let box: HTMLElement;
let root: ReturnType<typeof createRoot>;
const render = (node: import("react").ReactNode) =>
  act(async () => root.render(node));
const press = (el: Element | null | undefined) =>
  act(async () => (el as HTMLElement).click());
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (el) => (el.getAttribute("aria-label") ?? el.textContent) === name,
  );

beforeEach(() => {
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

let value: number | null = null;
function Row({ start, ...props }: { start: number } & Partial<CountRowProps>) {
  const [count, setCount] = useState<number | null>(start);
  value = count;
  return <CountRow value={count} onChange={setCount} {...props} />;
}
const field = () => {
  const el = box.querySelector("input");
  assert.ok(el);
  return el;
};
const type = (text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(field(), text);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
const line = () => box.querySelector('[data-slot="count-line"]')?.textContent;
const off = (name: string) => button(name)?.getAttribute("aria-disabled");

describe("CountRow", () => {
  test("6 and 12 set the number and show which it is", async () => {
    await render(<Row start={1} noun="beers" />);
    assert.ok(box.querySelector('[aria-label="How many beers"]'));
    await press(button("6 beers"));
    assert.equal(value, 6);
    assert.equal(button("6 beers")?.getAttribute("aria-pressed"), "true");
    await press(button("One more"));
    assert.equal(value, 7);
    assert.equal(button("6 beers")?.getAttribute("aria-pressed"), "false");
  });

  test("it opens without the field taking focus", async () => {
    await render(<Row start={1} />);
    assert.notEqual(document.activeElement, field());
  });

  test("one is the least: fewer waits but keeps its focus", async () => {
    await render(<Row start={2} />);
    await press(button("One fewer"));
    assert.equal(value, 1);
    assert.equal(off("One fewer"), "true");
    assert.equal(button("One fewer")?.disabled, false);
    await press(button("One fewer"));
    assert.equal(value, 1);
    assert.equal(line(), "", "the start says nothing");
  });

  test("99 is the most, and a third digit does nothing", async () => {
    await render(<Row start={9} />);
    await type("99");
    assert.equal(value, 99);
    assert.equal(line(), "99 at most");
    assert.equal(off("One more"), "true");
    await press(button("One more"));
    await type("999");
    assert.equal(value, 99);
    assert.equal(field().value, "99");
  });

  test("blank or 0 is no number: the caller's button waits", async () => {
    await render(<Row start={4} />);
    await type("");
    assert.equal(value, null);
    assert.equal(field().value, "");
    assert.equal(line(), "1 at least");
    await type("0");
    assert.equal(value, null);
    assert.equal(field().value, "0");
    await press(button("One more"));
    assert.equal(value, 1);
    assert.equal(field().value, "1");
  });

  test("H-182: the field and the line grow with the text", async () => {
    await render(<Row start={48} />);
    // `ch` and `lh` follow the text's own size; 48 and 17 px at the usual one.
    assert.match(field().className, /w-\[max\(3rem,calc\(2ch\+1rem\)\)\]/);
    assert.match(
      field().className,
      /\bh-auto\b.*\bmin-h-11\b|\bmin-h-11\b.*\bh-auto\b/,
    );
    const under = box.querySelector('[data-slot="count-line"]')?.className;
    assert.match(under ?? "", /min-h-\[1lh\]/);
    assert.doesNotMatch(under ?? "", /truncate|\sh-\[/);
  });

  test("a failed save takes the line; a save under way holds the row", async () => {
    await render(<Row start={99} line="Couldn’t save. Try again." busy />);
    assert.equal(line(), "Couldn’t save. Try again.");
    assert.equal(box.querySelector("fieldset")?.disabled, true);
  });
});
