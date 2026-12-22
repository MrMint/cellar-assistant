/**
 * L7: what is typed comes back after the form is closed, and only for the
 * person who typed it.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/cellars/new" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const viewer = { id: null as string | null };
mock.module("@/lib/api/auth-client", () => ({
  useSession: () => ({
    session: viewer.id === null ? null : { user: { id: viewer.id } },
    status: "ready",
  }),
}));

const { act, useRef, useState } = await import("react");
const { renderToString } = await import("react-dom/server");
const { createRoot, hydrateRoot } = await import("react-dom/client");
const { useKeptDraft } = await import("./use-kept-draft");

let form: {
  name: string;
  setName: (name: string) => void;
  restored: boolean;
  forget: () => void;
};
function Form() {
  const [name, setName] = useState("");
  const element = useRef<HTMLFormElement>(null);
  const { restored, forget } = useKeptDraft(
    "cellar:new",
    name === "" ? null : { name },
    (kept) => {
      const next = (kept as { name?: unknown } | null)?.name;
      setName(typeof next === "string" ? next : "");
      return typeof next === "string";
    },
    element,
  );
  form = { name, setName, restored, forget };
  return (
    <form ref={element}>
      <input
        aria-label="Name"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
    </form>
  );
}

const open = async () => {
  const root = createRoot(document.createElement("div"));
  const render = () => act(async () => root.render(<Form />));
  await render();
  return { render, close: () => act(async () => root.unmount()) };
};
const type = (name: string) => act(async () => form.setName(name));

beforeEach(() => {
  window.sessionStorage.clear();
  viewer.id = "a";
});

describe("a kept draft", () => {
  test("comes back when the form opens again, until it is forgotten", async () => {
    let page = await open();
    assert.equal(form.restored, false);
    await type("Garage");
    await page.close();

    page = await open();
    assert.equal(form.name, "Garage");
    assert.equal(form.restored, true);
    await type("Garage shelf");
    await act(async () => form.forget());
    await page.close();

    page = await open();
    assert.equal(form.name, "");
    await page.close();
  });

  test("A types, the session ends, B signs in on that form: it is empty", async () => {
    const page = await open();
    await type("A's cellar");
    viewer.id = null;
    await page.render();
    await type("A's cellar, more");
    viewer.id = "b";
    await page.render();
    assert.equal(form.name, "");
    assert.equal(form.restored, false);
    await page.close();

    const fresh = await open();
    assert.equal(form.name, "");
    await fresh.close();

    viewer.id = "a";
    const back = await open();
    assert.equal(form.name, "A's cellar, more");
    await back.close();
  });

  test("what is typed before the session answers stands, and is kept", async () => {
    viewer.id = null;
    let page = await open();
    await type("Quick");
    viewer.id = "a";
    await page.render();
    assert.equal(form.name, "Quick");
    await page.close();
    page = await open();
    assert.equal(form.name, "Quick");
    await page.close();
  });
});

test("H-102: what was typed before the page was ready stands, and is kept", async () => {
  const first = await open();
  await type("An older draft");
  await first.close();
  const host = document.createElement("div");
  host.innerHTML = renderToString(<Form />);
  document.body.append(host);
  const field = host.querySelector("input");
  assert.ok(field);
  field.value = "Garage";
  let root: ReturnType<typeof hydrateRoot> | undefined;
  await act(async () => {
    root = hydrateRoot(host, <Form />);
  });
  assert.equal(form.name, "Garage");
  assert.equal(field.value, "Garage");
  await act(async () => root?.unmount());
  await open();
  assert.equal(form.name, "Garage");
});
