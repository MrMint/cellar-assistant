/**
 * H-8 (decisions G, RA-2, N14): when one look-alike asks `Is this it?`.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isNearMatch } from "./machines";

const read = { values: { name: "Los Arcos Tequila" } };
const near = { name: "Los Arcos Reposado", confidence: 0.93 };
const base = {
  duplicateCheck: true,
  candidateCount: 1,
  topCandidate: near,
  defaults: read,
};

describe("isNearMatch", () => {
  test("one non-exact look-alike at p ≥ 0.9 asks", () => {
    assert.equal(isNearMatch(base), true);
  });

  test("the exact name is RA-2's sure lane: it lands, never asks", () => {
    assert.equal(
      isNearMatch({
        ...base,
        topCandidate: { name: "  los arcos tequila ", confidence: 0.97 },
      }),
      false,
    );
  });

  test("below the floor it does not ask", () => {
    assert.equal(
      isNearMatch({ ...base, topCandidate: { ...near, confidence: 0.89 } }),
      false,
    );
  });

  test("several look-alikes are Which one's, not this sheet's", () => {
    assert.equal(isNearMatch({ ...base, candidateCount: 2 }), false);
  });

  test("without the duplicate check nothing asks (today's flow)", () => {
    assert.equal(isNearMatch({ ...base, duplicateCheck: false }), false);
  });

  test("no candidate, no ask", () => {
    const { topCandidate: _t, ...none } = base;
    assert.equal(isNearMatch(none), false);
  });
});
