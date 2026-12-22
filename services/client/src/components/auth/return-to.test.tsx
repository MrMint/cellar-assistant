/**
 * Where `/sign-in` and `/sign-up` send a viewer, from the address to the
 * browser: an address whose `returnTo` leads off this site lands on Home by
 * every way in, and one on this site is kept.
 *
 * The pages, the forms, the social buttons and the auth client are the real
 * ones; the session, the network and `location.replace` are stood in for.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/sign-in" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let user: { id: string } | null = null;
mock.module("@/utilities/auth-server", () => ({
  getOptionalServerUser: async () => user,
}));
mock.module("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/sign-in",
  useSearchParams: () => new URLSearchParams(),
}));
mock.module("@/hooks/usePurgeUserCachesOnMount", () => ({
  usePurgeUserCachesOnMount: () => {},
}));

const replaced: string[] = [];
window.location.replace = (href: string | URL) => {
  replaced.push(String(href));
};
const social: { callbackURL: string; errorCallbackURL: string }[] = [];
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  // A provider that refuses keeps the browser on this page.
  if (String(url).includes("/sign-in/social")) {
    social.push(JSON.parse(String(init?.body)));
    return new Response("{}", { status: 500 });
  }
  return new Response("{}", { status: 200 });
}) as unknown as typeof fetch;

const { act } = await import("react");
type Element = import("react").ReactElement<{
  children: Element;
  returnTo?: string;
}>;
const { createRoot } = await import("react-dom/client");
const pages = {
  "/sign-in": (await import("@/app/sign-in/page")).default,
  "/sign-up": (await import("@/app/sign-up/page")).default,
};

/** The form the page answers with, past its Suspense. */
const formAt = async (page: keyof typeof pages, returnTo: string) => {
  const outer = pages[page]({
    searchParams: Promise.resolve({ returnTo }),
  }) as unknown as Element;
  const content = outer.props.children;
  return await (content.type as (props: unknown) => Promise<Element>)(
    content.props,
  );
};

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  user = null;
  replaced.length = 0;
  social.length = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const CASES = [
  ["/.//evil.example", "/"],
  ["/x/..//evil.example", "/"],
  ["/%2e//evil.example", "/"],
  ["/./\\evil.example", "/"],
  ["/cellars/abc?sort=name#top", "/cellars/abc?sort=name#top"],
  ["/a//b", "/a//b"],
] as const;

for (const page of ["/sign-in", "/sign-up"] as const) {
  describe(`${page}?returnTo=`, () => {
    for (const [asked, lands] of CASES) {
      test(`${asked}, signed in already: redirected to ${lands}`, async () => {
        user = { id: "me" };
        await assert.rejects(formAt(page, asked), {
          message: `redirect ${lands}`,
        });
      });

      test(`${asked}, with a password: lands on ${lands}`, async () => {
        const form = await formAt(page, asked);
        await act(async () => root.render(form));
        for (const [name, value] of [
          ["name", "Jo"],
          ["email", "jo@example.test"],
          ["password", "123456789"],
        ]) {
          const input = container.querySelector<HTMLInputElement>(
            `input[name="${name}"]`,
          );
          if (input !== null) input.value = value ?? "";
        }
        await act(async () => {
          container
            .querySelector("form")
            ?.dispatchEvent(
              new Event("submit", { bubbles: true, cancelable: true }),
            );
        });
        assert.deepEqual(replaced, [lands]);
      });

      test(`${asked}, with Google: comes back to ${lands}`, async () => {
        const form = await formAt(page, asked);
        await act(async () => root.render(form));
        const google = Array.from(container.querySelectorAll("button")).find(
          (button) => /Google/.test(button.textContent ?? ""),
        );
        await act(async () => google?.click());
        assert.equal(social.length, 1);
        assert.equal(social[0]?.callbackURL, `http://localhost${lands}`);
        assert.equal(
          new URL(social[0]?.errorCallbackURL ?? "").searchParams.get(
            "returnTo",
          ),
          lands,
        );
      });
    }
  });
}
