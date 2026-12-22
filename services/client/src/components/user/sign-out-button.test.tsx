/**
 * `SignOutButton`'s failure modes. The one that matters: once better-auth has
 * cleared the cookie, `completeSignOut` (a server action) is answered by the
 * proxy's redirect and rejects — and the viewer must still land on /sign-in.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/me" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const calls: string[] = [];
let signOutError: { message: string } | null = null;
let completeRejects = false;
/** While set, better-auth's sign-out waits on it (the "Signing out" state). */
let hold: Promise<void> | null = null;

mock.module("next/navigation", () => ({
  useRouter: () => ({
    replace: (href: string) => calls.push(`replace ${href}`),
    refresh: () => calls.push("refresh"),
    push: () => {},
  }),
}));
mock.module("@/lib/api/auth-client", () => ({
  authClient: {
    signOut: async () => {
      calls.push("signOut");
      if (hold !== null) await hold;
      return { error: signOutError };
    },
  },
  useSession: () => ({ session: null, status: "ready" }),
}));
mock.module("@/lib/pwa/purge-caches", () => ({
  purgeUserCaches: async () => {
    calls.push("purge");
  },
}));
mock.module("@/lib/auth/sign-out", () => ({
  completeSignOut: async () => {
    calls.push("complete");
    if (completeRejects) {
      throw new Error("An unexpected response was received from the server.");
    }
  },
}));
mock.module("@/components/app/notify", () => ({
  notify: (message: string) => calls.push(`notify ${message}`),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { SignOutButton } = await import("./SignOutButton");

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
const quiet = { warn: console.warn, error: console.error };

beforeEach(() => {
  calls.length = 0;
  signOutError = null;
  completeRejects = false;
  hold = null;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  console.warn = () => {};
  console.error = () => {};
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  console.warn = quiet.warn;
  console.error = quiet.error;
});

const signOut = async () => {
  await act(async () => root.render(<SignOutButton />));
  await act(async () => {
    container.querySelector("button")?.click();
    await new Promise((r) => setTimeout(r, 0));
  });
};

describe("what was typed (L7)", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    for (const key of [
      "ca.draft:u-1:cellar:new",
      "ca.draft:u-1:check-in:i-1",
      "ca.draft:u-1:new-list",
      "ca:list-details-draft:tl-1",
      "other",
    ]) {
      window.sessionStorage.setItem(key, "{}");
    }
  });
  test("signing out forgets every kept draft and nothing else", async () => {
    await signOut();
    assert.equal(window.sessionStorage.length, 1);
    assert.equal(window.sessionStorage.getItem("other"), "{}");
  });
  test("a failed sign-out keeps them", async () => {
    signOutError = { message: "no" };
    await signOut();
    assert.equal(window.sessionStorage.length, 5);
  });
});

describe("SignOutButton", () => {
  test("signs out, purges, completes, then replaces with /sign-in", async () => {
    await signOut();
    assert.deepEqual(calls, [
      "signOut",
      "purge",
      "complete",
      "replace /sign-in",
      "refresh",
    ]);
  });

  test("a rejected completeSignOut (proxy redirect) still lands on /sign-in", async () => {
    completeRejects = true;
    await signOut();
    assert.deepEqual(calls, [
      "signOut",
      "purge",
      "complete",
      "replace /sign-in",
      "refresh",
    ]);
  });

  test("me-signout: one press signs out, no confirm; it reads Signing out, busy, while it goes", async () => {
    let release = () => {};
    hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await signOut();
    const button = container.querySelector("button");
    assert.ok(button);
    assert.deepEqual(calls, ["signOut"]);
    assert.equal(container.querySelector('[role="dialog"]'), null);
    assert.equal(button.textContent?.trim(), "Signing out");
    assert.equal(button.getAttribute("aria-busy"), "true");
    assert.equal(button.disabled, true);
    await act(async () => {
      release();
      await new Promise((r) => setTimeout(r, 0));
    });
    assert.equal(calls.at(-2), "replace /sign-in");
  });

  test("a failed better-auth sign-out stays put, says so and keeps the cache", async () => {
    signOutError = { message: "network" };
    await signOut();
    assert.deepEqual(calls, [
      "signOut",
      "notify Couldn't sign out. Try again.",
    ]);
  });
});
