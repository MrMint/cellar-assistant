/**
 * New list's ⌘↩ (Lists-desktop `new-list`, DSB-53): the key creates the
 * list once, never twice for a double press while the first is on its way,
 * never with no name, and List details' ⌘↩ saves that list rather than
 * making a new one.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof window === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/tier-lists" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Call = { kind: "add" | "edit"; args: unknown[] };
const calls: Call[] = [];
let release: () => void = () => {};

const { validateTierListInput } = await import("../actions");
mock.module("../actions", () => ({
  validateTierListInput,
  useTierListActions: () => ({
    addTierListAction: (...args: unknown[]) => {
      calls.push({ kind: "add", args });
      // Held open until the test lets it land, as a slow network would.
      return new Promise((resolve) => {
        release = () => resolve({ success: true, tierListId: "tl-new" });
      });
    },
    editTierListAction: (...args: unknown[]) => {
      calls.push({ kind: "edit", args });
      return Promise.resolve({ success: true, tierListId: args[0] });
    },
  }),
}));

const React = await import("react");
const { act } = React;
const { createRoot, hydrateRoot } = await import("react-dom/client");
const { renderToString } = await import("react-dom/server");
const { Client, Provider } = await import("urql");
const { TierListForm } = await import("../TierListForm");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});

async function mount(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(<Provider value={client}>{node}</Provider>);
  });
  return {
    host,
    unmount: () => act(() => root.unmount()),
  };
}

const commandEnter = (target: Element) =>
  target.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Enter",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    }),
  );

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("New list's suggested name (R-54)", () => {
  const nameField = (host: HTMLElement) => {
    const field = host.querySelector("input");
    assert.ok(field);
    return field;
  };
  const picked = (field: HTMLInputElement) =>
    field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0);
  /** Focus, then the tap's own caret at the end, then its click. */
  const tap = (field: HTMLInputElement) =>
    act(async () => {
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
      field.click();
    });
  const type = (field: HTMLInputElement, text: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(field, text);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });

  test("focus selects it, by key or tap; a second tap places the caret", async () => {
    const view = await mount(<TierListForm onSubmitted={() => {}} />);
    const field = nameField(view.host);
    await act(async () => field.focus());
    assert.equal(picked(field), "My wines");
    await act(async () => field.blur());
    await tap(field);
    assert.equal(picked(field), "My wines");
    await tap(field);
    assert.equal(picked(field), "");
    await view.unmount();
  });

  test("a name you typed is never selected, even the same words", async () => {
    const view = await mount(<TierListForm onSubmitted={() => {}} />);
    const field = nameField(view.host);
    for (const name of ["Fridays", "My wines"]) {
      await type(field, name);
      await act(async () => field.blur());
      await tap(field);
      assert.equal(picked(field), "");
    }
    await view.unmount();
  });

  test("a restored draft's name is never selected", async () => {
    const draft = {
      name: "My wines",
      description: "For the holidays",
      privacy: "PRIVATE" as const,
      list_type: "wine",
    };
    for (const props of [{ defaults: draft }, { returned: draft }]) {
      const view = await mount(
        <TierListForm onSubmitted={() => {}} {...(props as object)} />,
      );
      const field = nameField(view.host);
      await tap(field);
      assert.equal(picked(field), "");
      await view.unmount();
    }
  });
});

describe("New list's ⌘↩", () => {
  beforeEach(() => {
    calls.length = 0;
  });

  test("a double ⌘↩ while the first create is on its way makes one list", async () => {
    const landed: string[] = [];
    const view = await mount(
      <TierListForm onSubmitted={(id) => landed.push(id)} />,
    );
    const name = view.host.querySelector("input");
    assert.ok(name);
    commandEnter(name);
    await settle();
    commandEnter(name);
    await settle();
    assert.equal(calls.filter((c) => c.kind === "add").length, 1);
    await act(async () => release());
    await settle();
    assert.deepEqual(landed, ["tl-new"]);
    // A create sends its name, description and audience, changed or not.
    assert.deepEqual(calls[0]?.args.slice(0, 3), [
      "My wines",
      undefined,
      "PRIVATE",
    ]);
    await view.unmount();
  });

  test("H-102: a name typed before the page is ready is the list's name", async () => {
    const form = (
      <Provider value={client}>
        <TierListForm onSubmitted={() => {}} />
      </Provider>
    );
    const host = document.createElement("div");
    host.innerHTML = renderToString(form);
    document.body.append(host);
    const [name, about] = host.querySelectorAll("input");
    assert.ok(name && about);
    assert.equal(name.value, "My wines");
    name.value = "Cellar picks";
    about.value = "For the holidays";
    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(host, form);
    });
    await settle();
    assert.equal(name.value, "Cellar picks");
    commandEnter(name);
    await settle();
    assert.deepEqual(calls[0]?.args.slice(0, 2), [
      "Cellar picks",
      "For the holidays",
    ]);
    await act(async () => release());
    await act(async () => root?.unmount());
  });

  test("with no name, ⌘↩ writes nothing", async () => {
    const view = await mount(
      <TierListForm
        onSubmitted={() => {}}
        defaults={{ name: "   ", list_type: "beer", privacy: "PRIVATE" }}
      />,
    );
    const name = view.host.querySelector("input");
    assert.ok(name);
    commandEnter(name);
    await settle();
    assert.equal(calls.length, 0);
    assert.match(view.host.textContent ?? "", /Needs a name/);
    await view.unmount();
  });

  test("List details' ⌘↩ saves that list and never makes a new one", async () => {
    const view = await mount(
      <TierListForm
        id="tl-7"
        onSubmitted={() => {}}
        defaults={{
          name: "Beers, ranked",
          privacy: "FRIENDS",
          list_type: "beer",
        }}
      />,
    );
    const name = view.host.querySelector("input");
    assert.ok(name);
    commandEnter(name);
    await settle();
    assert.deepEqual(
      calls.map((c) => [c.kind, c.args[0]]),
      [["edit", "tl-7"]],
    );
    await view.unmount();
  });
});
