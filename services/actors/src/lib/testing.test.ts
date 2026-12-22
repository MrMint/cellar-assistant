/** The harness's names. That a file gets its own database: updated-at-triggers.test.ts. */
import { describe, expect, it } from "vitest";
import { taggedDatabaseName } from "./testing.ts";

describe("taggedDatabaseName", () => {
  const suffix = "_run_123_1700000000";

  it("puts the tag before the run suffix, which test-db.sh drops by", () => {
    expect(taggedDatabaseName(`cellar_test${suffix}`, suffix, "triggers")).toBe(
      `cellar_test_triggers${suffix}`,
    );
  });

  it("shortens the base, never the tag or the suffix, to 63 bytes", () => {
    const long = `cellar_test_${"x".repeat(60)}`.slice(0, 63 - suffix.length);
    const names = ["w1", "w12"].map((tag) =>
      taggedDatabaseName(`${long}${suffix}`, suffix, tag),
    );
    expect(names.every((name) => name.length === 63)).toBe(true);
    expect(names[0]?.endsWith(`_w1${suffix}`)).toBe(true);
    expect(names[1]?.endsWith(`_w12${suffix}`)).toBe(true);
    expect(names.every((name) => name.startsWith("cellar_test"))).toBe(true);
  });
});
