/**
 * START-4, 5, 6: a refused sign-up says why on the field it is about, out
 * loud, and an email that already has an account goes along to sign-in
 * without going through the URL.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/sign-up" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    refresh: () => {},
    back: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/sign-up",
  useSearchParams: () => new URLSearchParams(),
}));

let answer: () => Promise<Response>;
globalThis.fetch = (() => answer()) as unknown as typeof fetch;

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { SignUpApiClient } = await import("./SignUpApiClient");
const { SignInApiClient } = await import("./SignInApiClient");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<SignUpApiClient key="up" />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const field = (id: string) =>
  container.querySelector<HTMLInputElement>(`#sign-up-${id}`);
const invalid = () =>
  ["name", "email", "password"].filter(
    (id) => field(id)?.getAttribute("aria-invalid") === "true",
  );
const alertText = () =>
  [...container.querySelectorAll('[role="alert"]')].map((el) => el.textContent);

const submit = async (email: string, password: string) => {
  const set = (id: string, value: string) => {
    const el = field(id);
    assert.ok(el);
    el.value = value;
  };
  set("email", email);
  set("password", password);
  await act(async () => {
    container
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
};

describe("a refused sign-up", () => {
  test("a short password marks only the password, and is announced", async () => {
    await submit("jane@example.com", "short");
    assert.deepEqual(invalid(), ["password"]);
    assert.deepEqual(alertText(), ["Needs 9 or more characters"]);
  });

  test("an email with an account: said under Email, and carried to sign-in", async () => {
    answer = async () =>
      Response.json(
        {
          message: "User already exists. Use another email.",
          code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
        },
        { status: 422 },
      );
    await submit("jane@example.com", "123456789");
    assert.deepEqual(invalid(), ["email"]);
    assert.deepEqual(alertText(), ["You already have an account. Sign in"]);
    const link = container.querySelector('[role="alert"] a');
    assert.equal(link?.getAttribute("href"), "/sign-in");

    const signInEmail = () =>
      container.querySelector<HTMLInputElement>("#sign-in-email")?.value;
    await act(async () => root.render(<SignInApiClient key="in" />));
    assert.equal(signInEmail(), "jane@example.com");
    // Once: a later visit to sign-in starts empty.
    await act(async () => root.render(<SignInApiClient key="again" />));
    assert.equal(signInEmail(), "");
  });

  test("a dropped connection is about no field", async () => {
    answer = () => Promise.reject(new TypeError("Failed to fetch"));
    await submit("jane@example.com", "123456789");
    assert.deepEqual(invalid(), []);
    assert.equal(alertText().length, 1);
    assert.doesNotMatch(alertText()[0] ?? "", /fetch/);
  });
});
