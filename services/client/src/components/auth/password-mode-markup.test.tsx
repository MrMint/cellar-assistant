/**
 * `/sign-in` and `/sign-up` in each `AUTH_PASSWORD_MODE`. The social buttons
 * keep the production markup (`82450ad1:src/components/auth/SignInClient.tsx`)
 * in every mode; what changes is whether a password form is offered.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { stripStyleBlocks } from "@/test-support/markup";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/sign-in",
  useSearchParams: () => new URLSearchParams(),
}));

const { SignInApiClient } = await import("./SignInApiClient");
const { SignUpApiClient } = await import("./SignUpApiClient");
const { FORMER_PASSWORD_USER_NOTE } = await import("./SocialButtons");
const { APP_PITCH } = await import("@/components/shell/shell-copy");
const { readPasswordMode } = await import("@/lib/auth/password-mode");

const render = (node: React.ReactNode) =>
  stripStyleBlocks(renderToStaticMarkup(node));

const SOCIAL = [
  "Continue with Google",
  "Continue with Discord",
  "Continue with Facebook",
];

const assertSocialButtons = (html: string) => {
  for (const label of SOCIAL) assert.ok(html.includes(label), label);
  // The production button: one real button per provider, icon then label,
  // never a submit (it must not post the password form it sits beside).
  const social = [
    ...html.matchAll(/<button([^>]*)>((?:(?!<\/button>)[\s\S])*)<\/button>/g),
  ].filter(([, , inner]) => inner.includes("Continue with"));
  assert.equal(social.length, 3);
  for (const [, attrs, inner] of social) {
    assert.ok(!attrs.includes('type="submit"'), attrs);
    assert.match(inner, /<svg[\s\S]*<\/svg>[\s\S]*Continue with/, inner);
  }
};

const hasPasswordInput = (html: string) => html.includes('type="password"');
const note = FORMER_PASSWORD_USER_NOTE;

describe("readPasswordMode", () => {
  test("unset or empty is enabled, so dev needs no change", () => {
    assert.equal(readPasswordMode({}), "enabled");
    assert.equal(readPasswordMode({ AUTH_PASSWORD_MODE: "" }), "enabled");
  });
  test("reads each mode", () => {
    for (const mode of ["enabled", "signin-only", "disabled"] as const) {
      assert.equal(readPasswordMode({ AUTH_PASSWORD_MODE: mode }), mode);
    }
  });
  test("an unknown value renders as disabled — the mode that offers least", () => {
    const original = console.error;
    console.error = () => {};
    try {
      assert.equal(
        readPasswordMode({ AUTH_PASSWORD_MODE: "false" }),
        "disabled",
      );
    } finally {
      console.error = original;
    }
  });
});

describe("sign-in page", () => {
  test("enabled (default): social buttons, an 'or' divider, the password form", () => {
    const html = render(<SignInApiClient />);
    assertSocialButtons(html);
    assert.ok(html.includes(">or<"));
    assert.ok(hasPasswordInput(html));
    assert.ok(html.includes('type="email"'));
    assert.match(html, /<h1\b[^>]*>Cellar Assistant<\/h1>/);
    assert.ok(html.includes("Sign in to your cellars"));
    assert.ok(html.includes(APP_PITCH), "START-7: what the app is");
    assert.match(html, /<a\b[^>]*href="\/sign-up"[^>]*>Create an account<\/a>/);
    // Shell-Entry: the providers come before the password form.
    assert.ok(
      html.indexOf("Continue with Facebook") < html.indexOf('type="email"'),
    );
    // The password field's toggle is "Show", so the field alone is named
    // "Password" (getByLabel("Password") finds one control).
    assert.match(
      html,
      /<button\b[^>]*aria-pressed="false"[^>]*>Show<\/button>/,
    );
    assert.ok(!/aria-label="[^"]*[Pp]assword/.test(html));
    assert.ok(!html.includes(note));
    assert.ok(!html.includes("Sign in with your password"));
  });

  test("signin-only: social buttons first, password form collapsed behind a toggle", () => {
    const html = render(<SignInApiClient passwordMode="signin-only" />);
    assertSocialButtons(html);
    assert.ok(!hasPasswordInput(html), "the form starts collapsed");
    const toggle = html.indexOf("Sign in with your password");
    assert.ok(toggle > html.indexOf("Continue with Facebook"));
    assert.match(
      html,
      /aria-expanded="false"[^>]*>Sign in with your password</,
    );
    assert.ok(!html.includes(note));
  });

  test("disabled: social buttons and the note for former password users, no form", () => {
    const html = render(<SignInApiClient passwordMode="disabled" />);
    assertSocialButtons(html);
    assert.ok(!hasPasswordInput(html));
    assert.ok(!html.includes('type="email"'));
    assert.ok(!html.includes(">or<"));
    assert.ok(!html.includes("Sign in with your password"));
    assert.ok(html.includes(note));
    // Facebook cannot link a former password user by email, so the note does
    // not offer it.
    assert.equal(
      note,
      "Used a password before? Sign in with Google or Discord using the same email to keep your account.",
    );
    assert.ok(!/forgot/i.test(html));
  });
});

describe("sign-up page", () => {
  test("enabled (default): providers first, then the password sign-up form", () => {
    const html = render(<SignUpApiClient />);
    assert.match(html, /<h1\b[^>]*>Create an account<\/h1>/);
    assertSocialButtons(html);
    assert.ok(html.includes(">or<"));
    assert.ok(hasPasswordInput(html));
    assert.ok(
      html.indexOf("Continue with Facebook") < html.indexOf('type="email"'),
    );
    assert.match(html, /<label\b[^>]*for="sign-up-name"[^>]*>Name<\/label>/);
    assert.ok(html.includes("Optional"));
    assert.ok(
      html.includes("Anyone using the app can see this, never your email"),
    );
    assert.ok(html.includes("9 or more characters"));
    assert.match(
      html,
      /<button\b[^>]*type="submit"[^>]*>[\s\S]*?Create account<\/button>/,
    );
    assert.ok(html.includes("Have an account?"));
  });

  for (const mode of ["signin-only", "disabled"] as const) {
    test(`${mode}: social buttons only`, () => {
      const html = render(<SignUpApiClient passwordMode={mode} />);
      assert.match(html, /<h1\b[^>]*>Create an account<\/h1>/);
      assertSocialButtons(html);
      assert.ok(!hasPasswordInput(html));
      assert.ok(!html.includes('type="email"'));
      assert.ok(!html.includes("sign-up-name"));
      assert.ok(html.includes('href="/sign-in"'));
    });
  }
});

describe("returnTo crosses between sign-in and sign-up (D19)", () => {
  const returnTo = "/cellars/abc/items";
  const encoded = 'returnTo=%2Fcellars%2Fabc%2Fitems"';

  test("sign-in's Sign up link carries it", () => {
    const html = render(<SignInApiClient returnTo={returnTo} />);
    assert.ok(html.includes(`href="/sign-up?${encoded}`), html);
  });

  for (const mode of ["enabled", "disabled"] as const) {
    test(`sign-up (${mode}) links back to sign-in with it`, () => {
      const html = render(
        <SignUpApiClient returnTo={returnTo} passwordMode={mode} />,
      );
      assert.ok(html.includes(`href="/sign-in?${encoded}`), html);
    });
  }

  test("without one, the links stay bare", () => {
    assert.ok(render(<SignInApiClient />).includes('href="/sign-up"'));
    assert.ok(render(<SignUpApiClient />).includes('href="/sign-in"'));
  });
});
