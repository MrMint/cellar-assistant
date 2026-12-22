/**
 * R-243: a barcode typed with a digit wrong is refused on its field before
 * anything is sent, and the drink can be added without it.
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
const render = async (sessionBarcode?: string) => {
  await act(async () =>
    root.render(
      <Provider value={client}>
        <OnboardingItemForm
          type="BEER"
          itemOnboardingId="o1"
          defaultValues={defaults}
          onCreated={() => {}}
          cellarId="c1"
          {...(sessionBarcode === undefined ? {} : { sessionBarcode })}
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
    /Add a bottle/.test(b.textContent ?? ""),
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
