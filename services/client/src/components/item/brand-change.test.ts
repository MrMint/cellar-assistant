/**
 * H5-177: `brandChangeMessage` moved here when the item page's ChangeBrand
 * row was deleted; the edit form's Maker row still shows it. The actor's own
 * English never reaches the person.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ApiFailure } from "@/lib/api/result";
import { brandChangeMessage } from "./brand-change";

const failure = (code: ApiFailure["code"]): ApiFailure => ({
  __typename: "ActorError",
  code,
  message: "the actor's own words",
  reason: null,
  retryAt: null,
});

describe("brandChangeMessage", () => {
  test("says who may change the maker, a lost connection, or to try again", () => {
    assert.equal(
      brandChangeMessage(failure("FORBIDDEN")),
      "Only whoever added this can change its maker.",
    );
    assert.equal(
      brandChangeMessage(failure("TRANSPORT")),
      "No connection — the maker wasn't changed. Try again.",
    );
    for (const code of ["NOT_FOUND", "UNKNOWN"] as const) {
      const message = brandChangeMessage(failure(code));
      assert.equal(message, "The maker wasn't changed. Try again.");
      assert.doesNotMatch(message, /actor's own words/);
    }
  });
});
