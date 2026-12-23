import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/add" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { CaptureStrip } = await import("./CaptureStrip");
const { PhotosSheet } = await import("./PhotosSheet");
type Entry = import("./strip").StripEntry;

let box: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});
const render = (node: import("react").ReactNode) =>
  act(async () => root.render(node));
const button = (name: string | RegExp) =>
  [...document.querySelectorAll("button")].find((el) => {
    const label = el.getAttribute("aria-label") ?? el.textContent ?? "";
    return typeof name === "string" ? label === name : name.test(label);
  });
const press = (name: string | RegExp) => act(async () => button(name)?.click());
const noop = () => {};

const answer = (id: string, name: string): Entry => ({
  id,
  status: "answer",
  name,
  itemType: "BEER",
  cellarId: "home",
});
const checked: Entry = {
  ...answer("c", "Boon"),
  status: "checked",
  checkIn: {
    entryId: "log",
    score: 4,
    rating: { itemId: "i", type: "BEER", score: 4 },
    sealed: null,
    placed: true,
  },
};

const strip = (entry: Entry, extra = {}) => (
  <CaptureStrip
    entries={[entry]}
    onOpenPhotos={noop}
    onFinish={noop}
    onAddNew={noop}
    onUndo={noop}
    onHowMany={noop}
    onCheckIn={noop}
    onOpenIt={noop}
    onRate={noop}
    {...extra}
  />
);

describe("Check in and Add on the strip", () => {
  test("at a bar: Check in filled at the left, Add outlined at the right", async () => {
    const onCheckIn = mock(noop);
    const onAddNew = mock(noop);
    await render(strip(answer("a", "Ærø"), { onCheckIn, onAddNew }));
    const row = document.querySelector('[data-slot="strip-offers"]');
    expect(
      [...(row?.querySelectorAll("button") ?? [])].map((el) => [
        el.textContent,
        el.dataset.variant,
      ]),
    ).toEqual([
      ["Check in", "default"],
      ["Add", "outline"],
    ]);
    await press("Check in Ærø");
    await press("Add Ærø");
    expect(onCheckIn).toHaveBeenCalledTimes(1);
    expect(onAddNew).toHaveBeenCalledTimes(1);
  });

  test("checked in: stars, Rate it 4, Undo, and nothing where Check in was", async () => {
    const onRate = mock(noop);
    const onUndo = mock(noop);
    await render(strip(checked, { onRate, onUndo }));
    expect(document.querySelector('[data-slot="strip-stars"]')).not.toBeNull();
    const row = document.querySelector('[data-slot="strip-offers"]');
    expect(row?.firstElementChild?.tagName).toBe("SPAN");
    expect(row?.textContent).toBe("Add");
    await press(/^Rate it 4/);
    await press("Undo the check-in");
    expect(onRate).toHaveBeenCalledTimes(1);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });
});

describe("Photos: what waits is answered in its row", () => {
  const sheet = (entries: readonly Entry[], extra = {}) => (
    <PhotosSheet
      open
      onOpenChange={noop}
      entries={entries}
      onFinish={noop}
      onAddNew={noop}
      onCheckIn={noop}
      onUndo={noop}
      onRetake={noop}
      onDone={noop}
      {...extra}
    />
  );
  const open = () =>
    [...document.querySelectorAll('[aria-expanded="true"]')].map((el) =>
      el.getAttribute("aria-label"),
    );

  test("the first is open, one at a time, and Done is not the filled one", async () => {
    const onCheckIn = mock(noop);
    const all = [checked, answer("a", "Ærø"), answer("b", "Rothaus")];
    await render(sheet(all, { onCheckIn }));
    expect(open()).toEqual(["Photo 1 of 3, not saved yet, Ærø"]);
    expect(button("Done")?.dataset.variant).toBe("outline");
    await press(/Rothaus$/);
    expect(open()).toEqual(["Photo 2 of 3, not saved yet, Rothaus"]);
    await press("Check in Rothaus");
    expect(onCheckIn).toHaveBeenCalledWith(all[2]);
    await press("Photo 2 of 3, not saved yet, Rothaus");
    expect(open()).toEqual([]);
  });

  test("answered, the next that waits opens", async () => {
    await render(sheet([answer("a", "Ærø"), answer("b", "Rothaus")]));
    await render(sheet([checked, answer("b", "Rothaus")]));
    expect(open()).toEqual(["Photo 1 of 2, not saved yet, Rothaus"]);
  });
});
