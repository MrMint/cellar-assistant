/**
 * F-291 (verify7 N-1): when Add here fails on the network the form never
 * shows the transport's own text ("[Network] Failed to fetch"); it says what
 * happened and what to do, and offline, that adding needs a connection.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CombinedError } from "urql";
import { placeMutationFailure } from "../actions";
import { placeSaveFailureWords } from "./CreatePlaceForm";

const networkDown = new CombinedError({
  networkError: new TypeError("Failed to fetch"),
});

describe("a place save that fails on the network (F-291)", () => {
  test("the action reports it as unreachable, in words", () => {
    const failure = placeMutationFailure(networkDown);
    assert.equal(failure.success, false);
    assert.equal(failure.unreachable, true);
    assert.doesNotMatch(failure.error ?? "", /\[Network\]|Failed to fetch/);
  });

  test("a resolver's error is not called a lost connection", () => {
    const failure = placeMutationFailure(
      new CombinedError({ graphQLErrors: [{ message: "Unexpected error." }] }),
    );
    assert.equal(failure.unreachable, undefined);
    assert.match(failure.error ?? "", /^That didn’t go through/);
  });

  test("offline, the form says adding needs a connection and the details are kept", () => {
    const words = placeSaveFailureWords({
      error: "anything",
      unreachable: true,
      offline: true,
      editing: false,
    });
    assert.match(words, /^You're offline\./);
    assert.match(words, /needs a connection/);
    assert.match(words, /kept/);
    assert.doesNotMatch(words, /\[Network\]|Failed to fetch/);
  });

  test("online but unreachable, the form says to check the connection and try again", () => {
    const words = placeSaveFailureWords({
      error: "anything",
      unreachable: true,
      offline: false,
      editing: false,
    });
    assert.match(words, /^Couldn't add the place\./);
    assert.match(words, /Check your connection and try again/);
  });

  test("editing, the words are about sending it for review", () => {
    const words = placeSaveFailureWords({
      unreachable: true,
      offline: true,
      editing: true,
    });
    assert.match(words, /Sending it for review needs a connection/);
  });

  test("any other refusal keeps the action's own sentence", () => {
    assert.equal(
      placeSaveFailureWords({
        error: "Name is too long",
        offline: false,
        editing: false,
      }),
      "Name is too long",
    );
    assert.equal(
      placeSaveFailureWords({ offline: false, editing: false }),
      "Something went wrong.",
    );
  });
});
