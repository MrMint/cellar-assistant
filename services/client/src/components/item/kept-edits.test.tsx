/**
 * XC-2 (L7): what is typed into This bottle and Edit details is there again
 * when the form reopens, only for the person who typed it, until it is saved
 * or thrown away.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/beers/b1/edit" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let viewer = "ana";
const realAuth = await import("@/lib/api/auth-client");
mock.module("@/lib/api/auth-client", () => ({
  ...realAuth,
  useSession: () => ({ session: { user: { id: viewer } }, pending: false }),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, refresh: () => {}, back: () => {} }),
  usePathname: () => "/beers/b1/edit",
  useSearchParams: () => new URLSearchParams(),
}));
const realUrql = await import("urql");
let answer: Record<string, unknown> = {};
const sent: unknown[] = [];
mock.module("urql", () => ({
  ...realUrql,
  useQuery: () => [{ data: undefined, fetching: false }, () => {}],
  useClient: () => ({}),
  useMutation: () => [
    { fetching: false },
    async (variables: { input?: unknown }) => {
      sent.push(variables.input);
      return { data: answer };
    },
  ],
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ThisBottleForm } = await import("./BottleFreshnessFields");
const { ItemForm } = await import("./ItemForm");

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  viewer = "ana";
  answer = {};
  sent.length = 0;
  sessionStorage.clear();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const settle = () => act(() => new Promise((r) => setTimeout(r, 20)));
const field = (selector: string) => {
  const input = host.querySelector<HTMLInputElement>(selector);
  assert.ok(input, selector);
  return input;
};
const type = async (selector: string, value: string) => {
  const input = field(selector);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input),
      "value",
    )?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
};
/** Closes the form (a Back, an Escape) and opens it again. */
const reopen = async (form: React.ReactElement) => {
  await act(async () => root.unmount());
  root = createRoot(host);
  await open(form);
};
const open = async (form: React.ReactElement) => {
  await act(async () => root.render(form));
  await settle();
};
const submit = async () => {
  await act(async () => {
    host
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await settle();
};
const discard = async () => {
  const button = [...host.querySelectorAll("button")].find(
    (b) => b.textContent === "Discard",
  );
  assert.ok(button, "Discard");
  await act(async () => button.click());
  await settle();
};

const bottle = (percentageRemaining: number) => (
  <ThisBottleForm
    bottle={{
      openAt: "2026-05-01T12:00:00.000Z",
      emptyAt: null,
      packagedOn: null,
      acquiredOn: null,
      drinkFrom: null,
      drinkUntil: null,
      priceAmount: 48,
      priceCurrency: "USD",
      location: "Rack A",
      percentageRemaining,
    }}
    itemType="BEER"
    cellarId="home"
    cellarItemId="b1"
    formId="this-bottle"
    cellarRow={null}
    onSaved={() => {}}
    onPending={() => {}}
  />
);
const details = (
  <ItemForm
    id="b1"
    type="BEER"
    defaultValues={{
      name: "Night Stout",
      description: "",
      country: "",
      attributes: {},
    }}
    onSavedHref="/beers/b1"
  />
);

for (const [name, form, at, was, saved] of [
  [
    "This bottle",
    bottle(60),
    "#fresh-location",
    "Rack A",
    { updateCellarItem: { __typename: "CellarItem", id: "b1" } },
  ],
  [
    "Edit details",
    details,
    '[name="name"]',
    "Night Stout",
    { updateItem: { __typename: "MutationUpdateItemSuccess", data: {} } },
  ],
] as const) {
  describe(`${name} keeps what was typed (XC-2)`, () => {
    test("closed and opened again, it is there and says so", async () => {
      await open(form);
      assert.doesNotMatch(host.textContent ?? "", /Your draft/);
      await type(at, "Typed text");
      await reopen(form);
      assert.equal(field(at).value, "Typed text");
      assert.match(host.textContent ?? "", /Your draft/);
    });

    test("Discard puts the saved text back, for good", async () => {
      await open(form);
      await type(at, "Typed text");
      await reopen(form);
      await discard();
      assert.equal(field(at).value, was);
      await reopen(form);
      assert.equal(field(at).value, was);
      assert.doesNotMatch(host.textContent ?? "", /Your draft/);
    });

    test("somebody else on the same phone never sees it", async () => {
      await open(form);
      await type(at, "Typed text");
      viewer = "ben";
      await reopen(form);
      assert.equal(field(at).value, was);
      assert.doesNotMatch(host.textContent ?? "", /Your draft/);
    });

    test("saved, it is forgotten", async () => {
      answer = saved;
      await open(form);
      await type(at, "Typed text");
      await submit();
      await reopen(form);
      assert.equal(field(at).value, was);
    });

    test("a save that failed keeps it", async () => {
      await open(form);
      await type(at, "Typed text");
      await submit();
      await reopen(form);
      assert.equal(field(at).value, "Typed text");
    });
  });
}

test("This bottle: a reopened dialog's first control is a field, not Discard", async () => {
  await open(bottle(60));
  await type("#fresh-location", "Rack B");
  await reopen(bottle(60));
  assert.match(host.textContent ?? "", /Discard/);
  assert.equal(host.querySelector("input, button")?.id, "fresh-acquiredOn");
});

test("This bottle: a pour since then is not undone by the draft", async () => {
  await open(bottle(60));
  await type("#fresh-location", "Rack B");
  await reopen(bottle(30));
  assert.equal(field("#fresh-location").value, "Rack B");
  assert.equal(
    host.querySelector("[role=slider]")?.getAttribute("aria-valuetext"),
    "30% left",
  );
});

const drafts = () =>
  Object.keys({ ...sessionStorage }).filter((key) =>
    key.startsWith("ca.draft"),
  );
const beer = (name: string, strength: string) => (
  <ItemForm
    id="b2"
    type="BEER"
    surface="sheet"
    defaultValues={{
      name,
      description: "",
      country: "",
      attributes: { alcoholContentPercentage: strength },
    }}
    onSaved={() => {}}
    brand={null}
  />
);
const STRENGTH = '[name="attributes.alcoholContentPercentage"]';
const SAVED = {
  updateItem: { __typename: "MutationUpdateItemSuccess", data: {} },
};

test("R-311: Edit details: a newer read behind the form is not the person's edit", async () => {
  answer = SAVED;
  await open(beer("Night Stout", "5"));
  await open(beer("Night Stout", "6"));
  assert.deepEqual(drafts(), []);
  // Nor is the older value it shows sent back with an edit that is.
  await type('[name="name"]', "Night Stout 2");
  await submit();
  assert.deepEqual(sent, [{ name: "Night Stout 2", beer: {} }]);

  await reopen(beer("Night Stout 2", "6"));
  assert.equal(field(STRENGTH).value, "6");
  assert.doesNotMatch(host.textContent ?? "", /Your draft/);
});

test("R-312: Edit details: a saved edit the server tidied is not a draft", async () => {
  answer = SAVED;
  await open(beer("Night Stout", "5"));
  await type('[name="name"]', "Night Stout Reserve ");
  await type(STRENGTH, "6");
  await submit();
  assert.deepEqual(sent, [
    { name: "Night Stout Reserve", beer: { alcoholContentPercentage: 6 } },
  ]);
  // The closing sheet still holds the form when the saved item arrives.
  await open(beer("Night Stout Reserve", "6"));
  assert.deepEqual(drafts(), []);

  // A form still there is typed in again: only what is new is kept and sent.
  await type('[name="name"]', "Night Stout Export");
  await reopen(beer("Night Stout Reserve", "7"));
  assert.equal(field('[name="name"]').value, "Night Stout Export");
  assert.equal(field(STRENGTH).value, "7");
});

test("R-312: a save that was refused keeps every field typed", async () => {
  answer = { updateItem: { __typename: "ForbiddenError", message: "no" } };
  await open(beer("Night Stout", "5"));
  await type('[name="name"]', "Night Stout Reserve ");
  await type(STRENGTH, "6");
  await submit();
  await reopen(beer("Night Stout", "5"));
  assert.equal(field('[name="name"]').value, "Night Stout Reserve ");
  assert.equal(field(STRENGTH).value, "6");
});

for (const [what, at, text] of [
  ["a space after where it lives", "#fresh-location", "Rack A "],
  ["the same price written longer", "#fresh-price", "48.00"],
] as const) {
  test(`R-313: This bottle: ${what} saves nothing and leaves no draft`, async () => {
    await open(bottle(60));
    await type(at, text);
    assert.equal(drafts().length, 1);
    await submit();
    assert.deepEqual(sent, []);
    assert.deepEqual(drafts(), []);
    await reopen(bottle(60));
    assert.doesNotMatch(host.textContent ?? "", /Your draft/);
  });
}

test("R-311: This bottle: a level poured behind the form is not put back", async () => {
  answer = { updateCellarItem: { __typename: "CellarItem", id: "b1" } };
  await open(bottle(60));
  await open(bottle(30));
  await type("#fresh-location", "Rack B");
  await submit();
  assert.deepEqual(sent, [{ location: "Rack B" }]);
});
