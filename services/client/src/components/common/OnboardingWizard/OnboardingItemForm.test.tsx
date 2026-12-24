/**
 * R-243: a barcode typed with a digit wrong is refused on its field before
 * anything is sent, and the drink can be added without it. R-247: Finish later
 * gives the form back however it ends.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (!GlobalRegistrator.isRegistered) {
  GlobalRegistrator.register({ url: "http://localhost/add" });
}
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// Who is signed in, which the form asks for what a reload brings back.
globalThis.fetch = (async () =>
  new Response(null, { status: 404 })) as unknown as typeof fetch;

mock.module("next/navigation", () => ({
  useRouter: () => ({ push() {}, replace() {}, back() {}, refresh() {} }),
  usePathname: () => "/add",
  useSearchParams: () => new URLSearchParams(),
}));
type Added = { barcode?: string };
const added: Added[] = [];
mock.module("./actors/createItem", () => ({
  createOnboardedItem: async (input: Added) => {
    added.push(input);
    return "i1";
  },
  addTypedBottles: async (input: Added) => {
    added.push(input);
    return { itemId: "i1", itemType: "BEER", count: 1, cellarItemIds: ["b1"] };
  },
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { OnboardingItemForm } = await import("./OnboardingItemForm");
const { emptyDefaults } = await import("./adapter");

const client = new Client({
  url: "http://localhost/api/graphql",
  exchanges: [fetchExchange],
  preferGetMethod: false,
  fetch: (async () =>
    new Response('{"data":{}}', {
      headers: { "content-type": "application/json" },
    })) as unknown as typeof fetch,
});
const defaults = {
  ...emptyDefaults(),
  settled: ["name", "brandName", "attributes.style"],
  brandName: "New Glarus",
  values: {
    ...emptyDefaults().values,
    name: "Spotted Cow",
    attributes: { style: "ALE" },
  },
};

let root: ReturnType<typeof createRoot>;
const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
const render = async (
  sessionBarcode?: string,
  more: Partial<Parameters<typeof OnboardingItemForm>[0]> = {},
) => {
  await act(async () =>
    root.render(
      <Provider value={client}>
        <OnboardingItemForm
          type="BEER"
          itemOnboardingId="o1"
          defaultValues={defaults}
          onCreated={() => {}}
          cellarId="c1"
          quantity={1}
          onQuantity={() => {}}
          {...(sessionBarcode === undefined ? {} : { sessionBarcode })}
          {...more}
        />
      </Provider>,
    ),
  );
  await flush();
};
const field = () => {
  const input = document.querySelector<HTMLInputElement>(
    '[data-field="barcode"] input',
  );
  assert.ok(input);
  return input;
};
const typeCode = async (value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(field(), value);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await flush();
};
const add = async () => {
  const button = [...document.querySelectorAll("button")].find((b) =>
    /Add a beer/.test(b.textContent ?? ""),
  );
  assert.ok(button);
  await act(async () => button.click());
  await flush();
};

beforeEach(() => {
  added.length = 0;
  sessionStorage.clear();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

test("how many: an empty number adds nothing; with no cellar there is no row", async () => {
  await render(undefined, { inCellar: true });
  const count = document.querySelector<HTMLInputElement>(
    'fieldset[aria-label="How many beers"] input',
  );
  assert.ok(count);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(count, "");
    count.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const primary = [...document.querySelectorAll("button")].find((b) =>
    /Type a number/.test(b.textContent ?? ""),
  );
  assert.equal(primary?.disabled, true);
  await act(async () => primary?.click());
  assert.equal(added.length, 0);
  await render(undefined, { cellarId: undefined, inCellar: false });
  assert.equal(document.querySelector("fieldset"), null);
});

test("R-608: the count row isn't back under a tap that leaves a field", async () => {
  await render(undefined, { inCellar: true });
  const aside = () =>
    document
      .querySelector('fieldset[aria-label="How many beers"]')
      ?.closest("[class*='pointer-coarse:hidden']") != null;
  assert.equal(aside(), false);
  await act(async () => field().focus());
  assert.equal(aside(), true);
  await act(async () => field().blur());
  assert.equal(aside(), true, "until the tap has landed");
  await act(async () => {
    await new Promise((r) => setTimeout(r, 400));
  });
  assert.equal(aside(), false);
  // A picker's search box is gone with no blur: the focus is on its button.
  await act(async () => field().focus());
  await act(async () => {
    document
      .querySelector('button[role="combobox"]')
      ?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 400));
  });
  assert.equal(aside(), false);
});

test("a number that fails its check digit is refused on the field, nothing sent", async () => {
  await render();
  await typeCode("4006381333932");
  field().blur();
  await add();
  assert.equal(added.length, 0);
  // It sits under the footer, so the refusal has to bring it into view.
  assert.equal(document.activeElement, field());
  assert.equal(field().getAttribute("aria-invalid"), "true");
  assert.match(
    document.body.textContent ?? "",
    /This doesn’t look like a barcode/,
  );
  // Cleared, the drink goes in without one.
  await typeCode("");
  assert.equal(field().getAttribute("aria-invalid"), null);
  await add();
  assert.deepEqual(
    added.map((a) => a.barcode),
    [""],
  );
});

for (const code of ["4006381333931", "SHOP-42"]) {
  test(`${code} is saved as typed`, async () => {
    await render();
    await typeCode(code);
    await add();
    assert.deepEqual(
      added.map((a) => a.barcode),
      [code],
    );
  });
}

test("a draft that came with a mistyped number is not held up by it", async () => {
  await render("4006381333932");
  await add();
  assert.equal(added.length, 1);
});

const named = (name: string) => {
  const input = document.querySelector<HTMLInputElement>(`[name="${name}"]`);
  assert.ok(input, name);
  return input;
};
const typeIn = async (name: string, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(named(name), value);
    named(name).dispatchEvent(new Event("input", { bubbles: true }));
  });
  await flush();
};
const finishLater = async () => {
  const button = [...document.querySelectorAll("button")].find((b) =>
    /Finish later/.test(b.textContent ?? ""),
  );
  assert.ok(button);
  await act(async () => button.click());
  await flush();
  return button;
};
const usable = (later: HTMLButtonElement) => {
  assert.equal(later.disabled, false, "Finish later");
  assert.equal(named("name").disabled, false, "the fields");
};

test("R-247: Finish later over a value out of range leaves it to be corrected", async () => {
  await render();
  await typeIn("attributes.alcoholContentPercentage", "150");
  const later = await finishLater();
  assert.match(document.body.textContent ?? "", /0 to 100/);
  usable(later);
  assert.equal(named("attributes.alcoholContentPercentage").disabled, false);
  assert.equal(
    document.activeElement,
    named("attributes.alcoholContentPercentage"),
  );
});

test("R-247: a refused save gives the form back", async () => {
  // The stubbed server answers nothing, which is a save that didn't go through.
  await render();
  usable(await finishLater());
});

test("R-247: a look that breaks gives the form back, and Add goes on", async () => {
  await render(undefined, {
    lookAgain: () => Promise.reject(new Error("broken")),
  });
  usable(await finishLater());
  await add();
  assert.equal(added.length, 1);
});

test("R-247: a draft changed somewhere else gives the form back", async () => {
  await render(undefined, { lookAgain: async () => "changed" });
  usable(await finishLater());
});

for (const [was, now, attributes, left] of [
  [
    "WINE",
    "SPIRIT",
    { style: "RED", vintage: "2019-01-01" },
    { style: "", vintage: "2019-01-01" },
  ],
  [
    "BEER",
    "SPIRIT",
    { style: "SAISON", alcoholContentPercentage: "6.5" },
    { style: "", alcoholContentPercentage: "6.5" },
  ],
  ["COFFEE", "TEA", { cultivar: "BOURBON" }, { cultivar: "" }],
] as const) {
  test(`WM-3: a ${was} changed to ${now} keeps only what both have`, async () => {
    const read = {
      ...defaults,
      values: { ...defaults.values, attributes },
    } as unknown as typeof defaults;
    await render(undefined, { type: was, defaultValues: read });
    await render(undefined, { type: now, defaultValues: read });
    for (const [key, value] of Object.entries(left)) {
      assert.equal(named(`attributes.${key}`).value, value, key);
    }
    assert.equal(named("name").value, "Spotted Cow");
    const line = document.body.textContent?.split("Guessed: ")[1] ?? "";
    const guesses = line.split("Looks right")[0] ?? "";
    const style = Object.values(attributes)[0] ?? "";
    assert.equal(guesses.includes(style), false, guesses);
  });
}
