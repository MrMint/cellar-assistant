/**
 * `toPageArgs` (perf-1202 C4): the `offset` argument `Cellar.itemGroups` and
 * `TierList.items` declare reaches the actor checked, and never alongside
 * `after`.
 */
import { offsetCursor, ValidationError } from "@cellar-assistant/contracts";
import { describe, expect, it } from "vitest";
import { toPageArgs } from "./pagination.ts";

describe("toPageArgs offset (perf-1202 C4)", () => {
  it("passes a non-negative offset through", () => {
    expect(toPageArgs({ first: 10, offset: 30 })).toEqual({
      first: 10,
      after: null,
      offset: 30,
    });
    expect(toPageArgs({ first: 10, offset: 0 })).toEqual({
      first: 10,
      after: null,
      offset: 0,
    });
  });

  it("leaves a connection without the argument exactly as it was", () => {
    expect(toPageArgs({ first: 5 })).toEqual({ first: 5, after: null });
    expect(toPageArgs({ first: 5, offset: null })).toEqual({
      first: 5,
      after: null,
    });
  });

  it("refuses offset with after, and a negative or fractional offset", () => {
    expect(() =>
      toPageArgs({ first: 5, offset: 2, after: offsetCursor(1) }),
    ).toThrow(ValidationError);
    expect(() => toPageArgs({ first: 5, offset: -1 })).toThrow(ValidationError);
    expect(() => toPageArgs({ first: 5, offset: 1.5 })).toThrow(
      ValidationError,
    );
  });

  it("keeps the cap on first", () => {
    expect(() => toPageArgs({ first: 101, offset: 0 })).toThrow(
      ValidationError,
    );
  });
});
