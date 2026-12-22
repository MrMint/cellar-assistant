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
const { useKeptDraft, useTypedEarly } = await import("./use-kept-draft");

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

test("R-43: typed before the session answers, over an older draft: both are kept", async () => {
  window.sessionStorage.setItem(
    "ca.draft:a:pair",
    JSON.stringify({ name: "Older", notes: "Long notes", open: false }),
  );
  type Pair = { name?: string; notes?: string; open?: boolean };
  let now: Pair = {};
  let toggle = () => {};
  function PairForm() {
    const [values, setValues] = useState<Pair>({});
    const element = useRef<HTMLFormElement>(null);
    useKeptDraft(
      "pair",
      Object.keys(values).length === 0 ? null : values,
      (kept, typed) => {
        setValues({ ...(kept as Pair), ...(typed as Pair | null) });
        return true;
      },
      element,
    );
    now = values;
    toggle = () => setValues((was) => ({ ...was, open: true }));
    const input = (key: "name" | "notes") => (
      <input
        aria-label={key}
        value={values[key] ?? ""}
        onChange={(event) =>
          setValues((was) => ({ ...was, [key]: event.target.value }))
        }
      />
    );
    return (
      <form ref={element}>
        {input("name")}
        {input("notes")}
      </form>
    );
  }
  viewer.id = null;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = () => act(async () => root.render(<PairForm />));
  await render();
  const field = host.querySelector<HTMLInputElement>("[aria-label=name]");
  assert.ok(field);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(field),
      "value",
    )?.set?.call(field, "N");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => toggle());
  viewer.id = "a";
  await render();
  const whole = { name: "N", notes: "Long notes", open: true };
  assert.deepEqual(now, whole);
  assert.deepEqual(
    JSON.parse(window.sessionStorage.getItem("ca.draft:a:pair") ?? "null"),
    whole,
  );
  await act(async () => root.unmount());
});

/**
 * R-39, R-41. Measured in Chromium 159 and WebKit 27.2: after a full load away
 * and Back, a form that is off comes back empty, except that WebKit refills a
 * field naming its own `autocomplete`. One that is on gets its text areas
 * refilled by position, so a second step's text landed in Notes.
 */
test("R-39: every form that keeps a draft turns the browser's refill off", async () => {
  const src = new URL("../../", import.meta.url).pathname;
  for (const path of [
    "components/recipe/editor/RecipeEditor.tsx",
    "components/cellar/CellarForm.tsx",
    "components/user/ProfileEditor.tsx",
    "components/tier-list/TierListForm.tsx",
  ]) {
    const source = await Bun.file(src + path).text();
    const form = /<form\s[\s\S]*?ref=\{formRef\}\s+autoComplete="off"/;
    assert.match(source, form, path);
    const others = [...source.matchAll(/autoComplete=(\S+)/g)]
      .map((match) => match[1])
      .filter((value) => value !== '"off"');
    assert.deepEqual(others, [], path);
  }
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

describe("R-21: some of the fields hold text the page didn't hear", () => {
  type Values = { name: string; notes: string };
  const BLANK: Values = { name: "", notes: "" };
  let page: { values: Values; restored: boolean };
  function Recipe() {
    const [values, setValues] = useState(BLANK);
    const element = useRef<HTMLFormElement>(null);
    const { restored } = useKeptDraft(
      "recipe:new",
      values.name + values.notes === "" ? null : values,
      (kept) => {
        const known = typeof (kept as Values | null)?.name === "string";
        setValues(known ? (kept as Values) : BLANK);
        return known;
      },
      element,
    );
    page = { values, restored };
    const input = (key: keyof Values) => (
      <input
        aria-label={key}
        value={values[key]}
        onChange={(event) =>
          setValues((now) => ({ ...now, [key]: event.target.value }))
        }
      />
    );
    return (
      <form ref={element}>
        {input("name")}
        {input("notes")}
      </form>
    );
  }
  const KEY = "ca.draft:a:recipe:new";
  const stored = () => JSON.parse(window.sessionStorage.getItem(KEY) ?? "null");
  const keep = (kept: unknown) =>
    window.sessionStorage.setItem(KEY, JSON.stringify(kept));
  const back = async (filled: Partial<Values>) => {
    const host = document.createElement("div");
    host.innerHTML = renderToString(<Recipe />);
    document.body.append(host);
    const field = (key: string) => {
      const found = host.querySelector<HTMLInputElement>(`[aria-label=${key}]`);
      assert.ok(found);
      return found;
    };
    for (const [key, text] of Object.entries(filled)) field(key).value = text;
    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(host, <Recipe />);
    });
    return {
      field,
      render: () => act(async () => root?.render(<Recipe />)),
      close: () => act(async () => root?.unmount()),
    };
  };

  test("the draft comes back whole, the filled field over it", async () => {
    keep({ name: "Smoky Negroni", notes: "From Ana" });
    const view = await back({ notes: "From Ana, stirred" });
    const whole = { name: "Smoky Negroni", notes: "From Ana, stirred" };
    assert.deepEqual(page.values, whole);
    assert.equal(page.restored, true);
    assert.equal(view.field("notes").value, "From Ana, stirred");
    assert.deepEqual(stored(), whole);
    await view.close();
  });

  test("the same when the session answers late, with what was typed meanwhile", async () => {
    keep({ name: "Smoky Negroni", notes: "From Ana" });
    viewer.id = null;
    let view = await back({ notes: "From Ana" });
    viewer.id = "a";
    await view.render();
    assert.deepEqual(page.values, { name: "Smoky Negroni", notes: "From Ana" });
    await view.close();

    viewer.id = null;
    view = await back({ notes: "From Ana" });
    const name = view.field("name");
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(name),
        "value",
      )?.set?.call(name, "Mezcal Negroni");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    viewer.id = "a";
    await view.render();
    const whole = { name: "Mezcal Negroni", notes: "From Ana" };
    assert.deepEqual(page.values, whole);
    assert.deepEqual(stored(), whole);
    await view.close();
  });

  test("a draft this form can't open doesn't take the filled field with it", async () => {
    keep({ other: 1 });
    const view = await back({ notes: "From Ana" });
    assert.deepEqual(page.values, { name: "", notes: "From Ana" });
    assert.equal(page.restored, false);
    await view.close();
  });

  test("H-102: with no draft, every field typed early stands", async () => {
    const view = await back({ name: "Negroni", notes: "From Ana" });
    const whole = { name: "Negroni", notes: "From Ana" };
    assert.deepEqual(page.values, whole);
    assert.deepEqual(stored(), whole);
    assert.equal(page.restored, false);
    await view.close();
  });

  test("nobody else's draft is restored under it", async () => {
    keep({ name: "Smoky Negroni", notes: "" });
    viewer.id = "b";
    const view = await back({ notes: "Mine" });
    assert.deepEqual(page.values, { name: "", notes: "Mine" });
    await view.close();
    assert.deepEqual(stored(), { name: "Smoky Negroni", notes: "" });
  });
});

describe("R-275: a text area that came with saved text", () => {
  let heard = "";
  const typeIn = (area: HTMLTextAreaElement, text: string) => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(area),
      "value",
    )?.set?.call(area, text);
    area.dispatchEvent(new Event("input", { bubbles: true }));
  };
  function Details({ saved }: { saved: string }) {
    const [text, setText] = useState(saved);
    const element = useRef<HTMLFormElement>(null);
    useTypedEarly(element);
    heard = text;
    return (
      <form ref={element}>
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </form>
    );
  }
  function Steps({ saved }: { saved: string }) {
    const [text, setText] = useState(saved);
    const element = useRef<HTMLFormElement>(null);
    useKeptDraft(
      "recipe:r-1",
      text === saved ? null : { text },
      (kept) => {
        const next = (kept as { text?: unknown } | null)?.text;
        if (typeof next !== "string") return false;
        setText(next);
        return true;
      },
      element,
    );
    heard = text;
    return (
      <form ref={element}>
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </form>
    );
  }
  const wake = async (
    Form: typeof Details,
    saved: string,
    early: string | null,
  ) => {
    const host = document.createElement("div");
    host.innerHTML = renderToString(<Form saved={saved} />);
    document.body.append(host);
    const area = host.querySelector("textarea");
    assert.ok(area);
    if (early !== null) area.value = early;
    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(host, <Form saved={saved} />);
    });
    return { area, close: () => act(async () => root?.unmount()) };
  };

  for (const [name, Form] of [
    ["a form that keeps no draft", Details],
    ["a form that keeps one", Steps],
  ] as const) {
    test(`words typed before the page woke stand: ${name}`, async () => {
      const page = await wake(Form, "Dark fruit", "Dark fruit, long");
      assert.equal(page.area.value, "Dark fruit, long");
      assert.equal(heard, "Dark fruit, long");
      await act(async () => typeIn(page.area, "Dark fruit, long and dry"));
      assert.equal(heard, "Dark fruit, long and dry");
      assert.equal(page.area.value, "Dark fruit, long and dry");
      await page.close();
    });
  }

  test("nothing typed: nothing is said, whatever its line ends", async () => {
    const page = await wake(Details, "One\r\nTwo", null);
    assert.equal(heard, "One\r\nTwo");
    await page.close();
  });
});
