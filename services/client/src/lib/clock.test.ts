/**
 * MC-clock (phase 5A plan, L20): `now()` is `Date.now()` in production, and outside production
 * the `ca-fixture-now` cookie's instant plus the time elapsed since the clock first read it.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { FIXTURE_NOW_COOKIE, fixtureInstant, makeClock } from "./clock.ts";

const BOARD_DAY = "2026-12-02T18:00:00";

test("the cookie's name is the one board-shot sets", () => {
  assert.equal(FIXTURE_NOW_COOKIE, "ca-fixture-now");
});

test("fixtureInstant reads the cookie among others, URI-encoded or not", () => {
  const at = Date.parse(BOARD_DAY);
  assert.equal(fixtureInstant(`a=1; ca-fixture-now=${BOARD_DAY}; b=2`), at);
  assert.equal(
    fixtureInstant(`ca-fixture-now=${encodeURIComponent(BOARD_DAY)}`),
    at,
  );
});

test("fixtureInstant ignores a missing, empty or unreadable cookie", () => {
  assert.equal(fixtureInstant(""), null);
  assert.equal(fixtureInstant("other=2026-12-02"), null);
  assert.equal(fixtureInstant("ca-fixture-now="), null);
  assert.equal(fixtureInstant("ca-fixture-now=yesterday"), null);
  // A cookie whose name only ends in ours is not ours.
  assert.equal(fixtureInstant(`x-ca-fixture-now=${BOARD_DAY}`), null);
});

test("in production the cookie is never read: now() is the wall clock", () => {
  let wall = 1_000;
  const clock = makeClock({
    production: true,
    cookie: () => `ca-fixture-now=${BOARD_DAY}`,
    wall: () => wall,
  });
  assert.equal(clock.now(), 1_000);
  wall = 5_000;
  assert.equal(clock.now(), 5_000);
});

test("outside production the cookie's instant runs on from the first read", () => {
  let wall = 1_000_000;
  const clock = makeClock({
    production: false,
    cookie: () => `ca-fixture-now=${BOARD_DAY}`,
    wall: () => wall,
  });
  assert.equal(clock.now(), Date.parse(BOARD_DAY));
  wall += 2_500;
  assert.equal(clock.now(), Date.parse(BOARD_DAY) + 2_500);
});

test("outside production with no cookie, now() is the wall clock", () => {
  const clock = makeClock({
    production: false,
    cookie: () => "",
    wall: () => 42,
  });
  assert.equal(clock.now(), 42);
});

test("with no document (a server render) now() is the wall clock", () => {
  const clock = makeClock({
    production: false,
    cookie: () => null,
    wall: () => 7,
  });
  assert.equal(clock.now(), 7);
});
