/**
 * L9: a failure is words for a person, whatever URQL or the server said.
 */
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { CombinedError } from "urql";
import {
  failureFromTransport,
  SIGNED_OUT_MESSAGE,
  signInAgain,
  signInAgainHref,
  unwrapResult,
} from "./result.ts";

const answered = (message: string, code?: string) =>
  failureFromTransport(
    new CombinedError({ graphQLErrors: [{ message, extensions: { code } }] }),
  );

describe("failureFromTransport (RESILIENCE-16)", () => {
  test("no connection is said without URQL's words", () => {
    const failure = failureFromTransport(
      new CombinedError({ networkError: new TypeError("Failed to fetch") }),
    );
    assert.equal(
      failure.message,
      "The server did not answer. Check your connection and try again.",
    );
  });
  test("a resolver that threw never shows its own message", () => {
    assert.equal(
      answered("column recipes.name does not exist").message,
      "That didn’t go through. Try again in a moment.",
    );
  });
  test("a refused session says sign in again", () => {
    const failure = answered("Unauthenticated", "UNAUTHENTICATED");
    assert.equal(failure.reason, "SIGNED_OUT");
    assert.equal(failure.message, SIGNED_OUT_MESSAGE);
  });
  test("a rate limit keeps how long to wait, and a caller's sentence stands", () => {
    const wait = "Too many requests. Try again in 3 seconds.";
    assert.equal(answered(wait, "RATE_LIMITED").message, wait);
    assert.equal(
      failureFromTransport({ message: "No lists" }).message,
      "No lists",
    );
  });
});

describe("signing in again (RESILIENCE-9, -10)", () => {
  const original = (globalThis as { window?: unknown }).window;
  afterEach(() => {
    (globalThis as { window?: unknown }).window = original;
  });
  const at = (pathname: string, search = "") => {
    const went: string[] = [];
    (globalThis as { window?: unknown }).window = {
      location: { pathname, search, assign: (to: string) => went.push(to) },
    };
    return went;
  };

  test("comes back to the page, and never nests", () => {
    at("/cellars/c-1", "?q=red");
    assert.equal(
      signInAgainHref(),
      `/sign-in?returnTo=${encodeURIComponent("/cellars/c-1?q=red")}`,
    );
    at("/sign-in", "?returnTo=%2Fme");
    assert.equal(signInAgainHref(), "/sign-in");
    at("/sign-up");
    assert.equal(signInAgainHref(), "/sign-in");
  });

  test("VH-13: on the sign-in page already, Sign in keeps the way back it was given", () => {
    const went = at("/sign-in", "?returnTo=%2Fadd%3Ftyping%3D1");
    signInAgain(SIGNED_OUT_MESSAGE).undo?.();
    assert.deepEqual(went, ["/sign-in?returnTo=%2Fadd%3Ftyping%3D1"]);
    const outside = at("/sign-in", "?returnTo=https%3A%2F%2Fevil.example");
    signInAgain(SIGNED_OUT_MESSAGE).undo?.();
    assert.deepEqual(outside, ["/sign-in"]);
  });

  test("a refused save's toast offers Sign in; any other offers nothing", () => {
    const went = at("/wines/w-1");
    const refused = unwrapResult(
      {
        __typename: "NotFoundError",
        code: "NOT_FOUND",
        reason: "SIGNED_OUT",
        message: "whatever the server says",
      } as { __typename: string },
      "SetFavoritePayload",
    );
    assert.ok(!refused.ok);
    const action = signInAgain(refused.error.message);
    assert.equal(action.actionLabel, "Sign in");
    action.undo?.();
    assert.deepEqual(went, ["/sign-in?returnTo=%2Fwines%2Fw-1"]);
    assert.deepEqual(signInAgain("That didn’t go through."), {});
  });
});
