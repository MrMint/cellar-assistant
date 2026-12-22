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

import type { FreshnessBottle } from "./freshness";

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

const submit = () =>
  act(async () => {
    host
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });

const type = (id: string, value: string) =>
  act(async () => {
    const input = host.querySelector<HTMLInputElement>(`#${id}`);
    assert.ok(input);
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });

const render = async (over: Partial<FreshnessBottle> = {}) => {
  await act(async () => {
    root.render(
      <ThisBottleForm
        bottle={{ ...bottle, ...over }}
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
    const amount = field.querySelector("input");
    const currency = field.querySelector("select");
    assert.equal(amount?.id, "fresh-price");
    assert.equal(amount?.value, "48");
    // V1-34: a grey "48" in an empty field read as a price.
    assert.equal(amount?.getAttribute("placeholder"), null);
    assert.equal(currency?.value, "USD");
    assert.equal(currency?.getAttribute("aria-label"), "Price currency");
  });

  test("the save still sends the amount and its currency", async () => {
    await render();
    const currency = host.querySelector<HTMLSelectElement>(
      '[data-slot="price-field"] select[aria-label="Price currency"]',
    );
    assert.ok(currency);
    await act(async () => {
      currency.value = "EUR";
      currency.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await submit();
    const input = sent[0]?.input as Record<string, unknown> | undefined;
    assert.equal(input?.priceCurrency, "EUR");
  });

  test("a first price needs no currency typed, and the next one starts in the last used (ITEM-9)", async () => {
    localStorage.clear();
    const unpriced = { priceAmount: null, priceCurrency: null };
    await render(unpriced);
    await type("fresh-price", "12,50");
    await submit();
    assert.deepEqual(sent[0]?.input, {
      priceAmount: 12.5,
      priceCurrency: "USD",
    });
    localStorage.setItem("ca.price.currency", "EUR");
    await act(async () => root.unmount());
    root = createRoot(host);
    await render(unpriced);
    assert.equal(host.querySelector("select")?.value, "EUR");
  });
});

describe("This bottle's dates and level (ITEM-13, ITEM-20)", () => {
  test("Opened before Added is asked once, then saved", async () => {
    await render({ acquiredOn: "2025-10-09" });
    await type("fresh-openedOn", "2025-01-01");
    await submit();
    assert.equal(sent.length, 0);
    assert.match(
      host.querySelector('[role="alert"]')?.textContent ?? "",
      /Opened is before Added/,
    );
    await submit();
    assert.equal(sent.length, 1);
  });

  test("an open bottle shows its level; a sealed one does not", async () => {
    await render({ percentageRemaining: 100 });
    assert.equal(host.querySelector('[role="slider"]'), null);
    await render({ percentageRemaining: 100 });
    await type("fresh-openedOn", "2025-01-01");
    assert.equal(
      host.querySelector('[role="slider"]')?.getAttribute("aria-valuetext"),
      "100% left",
    );
  });
});
