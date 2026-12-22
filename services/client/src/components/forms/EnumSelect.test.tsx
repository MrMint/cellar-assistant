/**
 * Render tests for the restored `EnumSelect`: a required-aware labelled
 * select (a `combobox`), the old "Choose one…" / "Loading…" placeholders, and
 * disabled while loading. Asserted through the label/`for` pairing, roles and
 * `aria-*`, so the same tests hold for Joy's `Select` and Radix's.
 *
 * `useReferenceOptions` is replaced so the test controls the reference data
 * without a GraphQL server; everything between it and the markup — `useEnum`,
 * the option adapter, the formatters — is the real code.
 */

import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { act, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useForm, useWatch } from "react-hook-form";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { stripStyleBlocks } from "@/test-support/markup";

GlobalRegistrator.register({ url: "http://localhost/wines/1/edit" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
delete (Element.prototype as { animate?: unknown }).animate;

let fetching = false;
let countries: { value: string; comment: null }[] = [];
let failed: Error | undefined;
mock.module("@/components/item-api/useReferenceOptions", () => ({
  useReferenceOptions: () => ({
    optionsFor: () =>
      failed === undefined
        ? [
            { value: "ROSE", comment: null },
            { value: "RED", comment: null },
          ]
        : [],
    countries,
    fetching,
    error: failed,
  }),
}));

// After the DOM is there: react-dom looks for one as it loads.
const { createRoot } = await import("react-dom/client");
const { EnumSelect } = await import("./EnumSelect");
const { isDisabled, openTag } = await import("@/test-support/markup");

const render = (node: ReactNode) =>
  stripStyleBlocks(renderToStaticMarkup(node));

function Harness(props: {
  enumKey: Parameters<typeof EnumSelect>[0]["enumKey"];
  required?: boolean;
  value?: string;
}) {
  const { control } = useForm<{ field: string | null }>({
    defaultValues: { field: props.value ?? null },
  });
  return (
    <EnumSelect
      name="field"
      control={control}
      enumKey={props.enumKey}
      label="Style"
      required={props.required}
    />
  );
}

describe("EnumSelect (restored)", () => {
  test("FormControl > FormLabel + Select, old placeholder", () => {
    fetching = false;
    const html = render(<Harness enumKey="wineStyle" />);
    const id = /<label[^>]*for="([^"]+)"[^>]*>Style</.exec(html)?.[1];
    assert.ok(id, "the label names its control");
    assert.match(openTag(html, `id="${id}"`), /\srole="combobox"/);
    assert.ok(html.indexOf(">Style<") < html.indexOf('role="combobox"'));
    assert.match(html, />Choose one…</);
    assert.equal(isDisabled(openTag(html, 'role="combobox"')), false);
  });

  test("F-2: the field and trigger can shrink, so a long value never overflows 390", () => {
    fetching = false;
    const html = render(<Harness enumKey="wineStyle" />);
    assert.match(openTag(html, 'data-slot="field"'), /\bmin-w-0\b/);
    assert.match(openTag(html, 'role="combobox"'), /\bmin-w-0\b/);
  });

  test("loading: Loading… placeholder and disabled", () => {
    fetching = true;
    const html = render(<Harness enumKey="wineStyle" />);
    assert.match(html, />Loading…</);
    assert.equal(isDisabled(openTag(html, 'role="combobox"')), true);
  });

  test("static enums never wait on the reference query", () => {
    fetching = true;
    const html = render(<Harness enumKey="coffeeRoastLevel" />);
    assert.match(html, />Choose one…</);
  });

  test("required marks the control and label", () => {
    fetching = false;
    const html = render(<Harness enumKey="wineStyle" required />);
    assert.match(
      html,
      /<label[^>]*>Style<span[^>]*aria-hidden="true"[^>]*>\s*\*/,
    );
  });

  test("the Controller binds the select to the form field's name", () => {
    // Options register from an effect (Joy's did too, and Radix mounts its
    // items into a fragment after hydration), so a server render shows
    // neither the selected label nor its value — only the binding: the hidden
    // native control named for the field. Labels are covered by
    // enum-options.test.ts.
    fetching = false;
    const html = render(<Harness enumKey="wineStyle" value="ROSE" />);
    assert.match(
      html,
      /<(?:input|select)\b[^>]*aria-hidden="true"[^>]*name="field"/,
    );
    // A held value is not the placeholder.
    assert.doesNotMatch(html, />Choose one…</);
  });
});

describe("choosing and clearing", () => {
  let held: string | null = null;
  function Live(props: {
    enumKey: Parameters<typeof EnumSelect>[0]["enumKey"];
    required?: boolean;
    value: string;
  }) {
    const { control } = useForm<{ field: string | null }>({
      defaultValues: { field: props.value },
    });
    held = useWatch({ control, name: "field" });
    return (
      <form>
        <EnumSelect
          name="field"
          control={control}
          enumKey={props.enumKey}
          label="Field"
          required={props.required}
        />
      </form>
    );
  }
  let root: ReturnType<typeof createRoot> | undefined;
  const mount = async (node: ReactNode) => {
    const box = document.body.appendChild(document.createElement("div"));
    root = createRoot(box);
    await act(async () => root?.render(node));
  };
  afterEach(async () => {
    await act(async () => root?.unmount());
    document.body.innerHTML = "";
    countries = [];
    failed = undefined;
    fetching = false;
  });
  const native = () =>
    document.querySelector<HTMLSelectElement>('select[name="field"]');
  const rows = () =>
    [...document.querySelectorAll<HTMLElement>('[role="option"]')].map(
      (el) => el.textContent,
    );
  const press = async (el: HTMLElement | null | undefined) => {
    assert.ok(el);
    await act(async () => el.click());
  };
  const COUNTRIES = Array.from({ length: 20 }, (_, i) => ({
    value: `COUNTRY_${String.fromCharCode(65 + i)}`,
    comment: null,
  })).concat([{ value: "MEXICO", comment: null }]);

  test("V2-5: None clears a style that isn't required", async () => {
    await mount(<Live enumKey="wineStyle" value="RED" />);
    await press(document.querySelector<HTMLElement>('[role="combobox"]'));
    const select = native();
    assert.ok(select);
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        "value",
      )?.set?.call(select, "__none");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    assert.equal(held, "");
  });

  test("a required one offers no None", async () => {
    countries = COUNTRIES;
    await mount(<Live enumKey="country" value="MEXICO" required />);
    await press(document.querySelector<HTMLElement>('[role="combobox"]'));
    assert.equal(rows().length, 21);
    assert.equal(rows().includes("None"), false);
  });

  test("H-58: a long list is searched; V2-5: None clears it", async () => {
    countries = COUNTRIES;
    await mount(<Live enumKey="country" value="MEXICO" />);
    const field = () =>
      document.querySelector<HTMLElement>('[data-slot="search-select"]');
    assert.equal(field()?.textContent, "Mexico");
    await press(field());
    const search = document.querySelector<HTMLInputElement>("input");
    assert.ok(search);
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(search, "country c");
      search.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));
    });
    assert.deepEqual(rows(), ["Country C"]);
    await press(document.querySelector<HTMLElement>('[role="option"]'));
    assert.equal(held, "COUNTRY_C");
    await press(field());
    assert.equal(rows()[0], "None");
    await press(document.querySelector<HTMLElement>('[role="option"]'));
    assert.equal(held, "");
    assert.equal(field()?.textContent, "Choose one…");
  });

  test("V1-5: a list that failed to load never clears the value", async () => {
    failed = new Error("offline");
    await mount(<Live enumKey="country" value="MEXICO" />);
    assert.equal(held, "MEXICO");
    assert.match(document.body.textContent ?? "", /Mexico/);
  });
});
