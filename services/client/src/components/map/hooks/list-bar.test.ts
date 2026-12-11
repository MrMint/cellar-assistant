import { describe, expect, it } from "bun:test";
import { listBarMeta } from "./list-bar";

describe("listBarMeta (PLC-20, H5-91)", () => {
  it("names who sees the list and its size", () => {
    expect(listBarMeta("FRIENDS", 113)).toBe("Friends · 113 places");
    expect(listBarMeta("PRIVATE", 1)).toBe("Private · 1 place");
  });

  it("says Everyone for a public list, as the list page does (F-193)", () => {
    expect(listBarMeta("PUBLIC", 6)).toBe("Everyone · 6 places");
  });

  it("drops the count on an empty list", () => {
    expect(listBarMeta("PUBLIC", 0)).toBe("Everyone");
  });
});
