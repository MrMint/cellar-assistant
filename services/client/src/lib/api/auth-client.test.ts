import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { authClient } from "./auth-client.ts";

/**
 * W4 security F2: a sign-up with no display name sent the email address as
 * the name, and a display name is shown to every signed-in user.
 */
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const captureSignUpBody = async (
  input: Parameters<typeof authClient.signUp.email>[0],
): Promise<Record<string, unknown>> => {
  let body: unknown;
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    body = JSON.parse(String(init?.body));
    return Response.json({ token: "t", user: {} });
  }) as typeof fetch;
  await authClient.signUp.email(input);
  return body as Record<string, unknown>;
};

test("sign-up without a name sends an empty name, never the email", async () => {
  const body = await captureSignUpBody({
    email: "jane@example.com",
    password: "123456789",
  });
  assert.equal(body.name, "");
  assert.ok(!JSON.stringify(body.name).includes("@"));
});

test("sign-up with a name sends that name", async () => {
  const body = await captureSignUpBody({
    email: "jane@example.com",
    password: "123456789",
    name: "Jane",
  });
  assert.equal(body.name, "Jane");
});

/** L9 / START-3: a refusal is a plain sentence, never the server's text. */
const refusalFrom = async (answer: () => Response | Promise<never>) => {
  globalThis.fetch = (async () => answer()) as unknown as typeof fetch;
  const { error } = await authClient.signIn.email({
    email: "jane@example.com",
    password: "123456789",
  });
  return error;
};

test("a dropped connection never shows 'Failed to fetch'", async () => {
  const failure = () => Promise.reject(new TypeError("Failed to fetch"));
  const real = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  try {
    for (const [onLine, words] of [
      [false, "You're offline. Try again when you're connected."],
      [
        true,
        "Couldn't reach Cellar Assistant. Check your connection and try again.",
      ],
    ] as const) {
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: { onLine },
      });
      const error = await refusalFrom(failure);
      assert.equal(error?.message, words);
      assert.equal(error?.code, "NETWORK_ERROR");
    }
  } finally {
    if (real) Object.defineProperty(globalThis, "navigator", real);
  }
});

test("no status, no server text; the code is kept for the form", async () => {
  for (const [status, body, words] of [
    [429, { message: "Too many requests. Please try again later." }, /Wait/],
    [500, null, /isn't answering/],
    [401, { message: "account disabled" }, /Check what you typed/],
    [
      422,
      { message: "raw", code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" },
      /^You already have an account$/,
    ],
    [401, { message: "raw", code: "INVALID_EMAIL_OR_PASSWORD" }, /don't match/],
  ] as const) {
    const error = await refusalFrom(() => Response.json(body, { status }));
    assert.match(error?.message ?? "", words);
    assert.doesNotMatch(
      error?.message ?? "",
      /raw|disabled|requests|failed with|\d{3}/,
    );
    if (body !== null && "code" in body) assert.equal(error?.code, body.code);
  }
});
