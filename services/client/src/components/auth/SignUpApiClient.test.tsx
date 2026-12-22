/**
 * Sign-up checks the name in the form, on the field, before anything is sent
 * (RESILIENCE-26, PEOPLE-8): an address or a name over the limit.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/sign-up" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const sent: unknown[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/sign-up",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/hooks/usePurgeUserCachesOnMount", () => ({
  usePurgeUserCachesOnMount: () => {},
}));
mock.module("@/lib/api/auth-client", () => ({
  authClient: { signUp: { email: () => {} } },
  isEmailTaken: () => false,
  useAuthAction: () => ({
    run: async (input: unknown) => {
      sent.push(input);
    },
    pending: false,
    error: null,
  }),
}));
mock.module("./SocialButtons", () => ({
  SocialButtons: () => null,
  useSocialSignIn: () => ({
    ssoError: null,
    redirectingTo: null,
    start: () => {},
  }),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { SignUpApiClient } = await import("./SignUpApiClient");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  sent.length = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<SignUpApiClient />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const submit = async (name: string) => {
  for (const [field, value] of [
    ["name", name],
    ["email", "jo@example.test"],
    ["password", "123456789"],
  ]) {
    const input = container.querySelector<HTMLInputElement>(
      `input[name="${field}"]`,
    );
    assert.ok(input);
    input.value = value ?? "";
  }
  await act(async () => {
    container
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
};

const nameHint = () =>
  container.querySelector("#sign-up-name-hint")?.textContent ?? "";

describe("sign-up's name", () => {
  test("says who sees it", () => {
    assert.match(nameHint(), /Anyone using the app can see this/);
  });

  test("over 200 characters is refused on the field, unsent", async () => {
    await submit("a".repeat(201));
    assert.match(nameHint(), /Keep it to 200 characters/);
    assert.deepEqual(sent, []);
    await submit("a".repeat(200));
    assert.equal(sent.length, 1);
  });

  test("an address is refused on the field, unsent", async () => {
    await submit("jo@example.test");
    assert.match(nameHint(), /can't be an email/);
    assert.deepEqual(sent, []);
  });
});
