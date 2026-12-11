/**
 * F-203 (V2-fid-21, Cellars-desktop `item-bottle`): "This bottle" draws the
 * price as one field — "48 USD" — not a Price field and a Currency field
 * beside it. Both values stay editable, each with its own name, and the save
 * still sends the amount and its currency.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/wines/w1" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const sent: Record<string, unknown>[] = [];
const realUrql = await import("urql");
mock.module("urql", () => ({
  ...realUrql,
  useMutation: () => [
    { fetching: false },
    async (vars: Record<string, unknown>) => {
      sent.push(vars);
      return {
        data: { updateCellarItem: { __typename: "CellarItem", id: "b1" } },
      };
    },
  ],
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ThisBottleForm } = await import("./BottleFreshnessFields");

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  sent.length = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const bottle = {
  openAt: null,
  emptyAt: null,
  packagedOn: null,
  acquiredOn: null,
  drinkFrom: null,
  drinkUntil: null,
  priceAmount: 48,
  priceCurrency: "USD",
  location: null,
};

const render = async () => {
  await act(async () => {
    root.render(
      <ThisBottleForm
        bottle={bottle}
        itemType="WINE"
        cellarId="home"
        cellarItemId="b1"
        formId="this-bottle"
        cellarRow={null}
        onSaved={() => {}}
        onPending={() => {}}
      />,
    );
  });
};

describe("This bottle's price (F-203)", () => {
  test("one Price field holds the amount and its currency", async () => {
    await render();
    const labels = [...host.querySelectorAll("label")].map((l) =>
      l.textContent?.trim(),
    );
    assert.ok(labels.includes("Price"));
    assert.ok(!labels.includes("Currency"), "no second Currency field");
    const field = host.querySelector('[data-slot="price-field"]');
    assert.ok(field, "the price is one field");
    const inputs = field.querySelectorAll("input");
    assert.equal(inputs.length, 2);
    const [amount, currency] = [...inputs];
    assert.equal(amount?.id, "fresh-price");
    assert.equal(amount?.value, "48");
    assert.equal(currency?.value, "USD");
    assert.equal(currency?.getAttribute("aria-label"), "Price currency");
  });

  test("the save still sends the amount and its currency", async () => {
    await render();
    const currency = host.querySelector<HTMLInputElement>(
      '[data-slot="price-field"] input[aria-label="Price currency"]',
    );
    assert.ok(currency);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(currency, "EUR");
      currency.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      host
        .querySelector("form")
        ?.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
    });
    const input = sent[0]?.input as Record<string, unknown> | undefined;
    assert.equal(input?.priceCurrency, "EUR");
  });
});
