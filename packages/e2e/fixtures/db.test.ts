import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { postgresContainer } from "./db.ts";

describe("postgresContainer (H-70)", () => {
  test("the shared lane keeps its default", () => {
    for (const E2E_BASE_URL of [
      undefined,
      "http://localhost:3003",
      "http://127.0.0.1:3003/",
    ]) {
      assert.equal(
        postgresContainer({ E2E_BASE_URL }),
        "cellar-stack-postgres-1",
      );
    }
  });

  test("any other address without a container is refused, and says what to set", () => {
    for (const E2E_BASE_URL of [
      "http://localhost:3000",
      "http://localhost:3217",
      "https://example.test:3003",
    ]) {
      assert.throws(
        () => postgresContainer({ E2E_BASE_URL }),
        /Set E2E_POSTGRES_CONTAINER/,
      );
      assert.throws(
        () => postgresContainer({ E2E_BASE_URL, E2E_POSTGRES_CONTAINER: "" }),
        /Set E2E_POSTGRES_CONTAINER/,
      );
    }
  });

  test("a named container is used whatever the address", () => {
    assert.equal(
      postgresContainer({
        E2E_BASE_URL: "http://localhost:3217",
        E2E_POSTGRES_CONTAINER: "cellar-mine-postgres-1",
      }),
      "cellar-mine-postgres-1",
    );
  });
});
