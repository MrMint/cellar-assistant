/**
 * DSB-25/26, Map-desktop `plan` (L28): a plan's legs are straight distances,
 * Directions hands the stops to a maps app in pick order (at most ten), and
 * Save as list writes one new list holding the stops and nothing else.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { PlaceResult } from "../types";
import {
  PLAN_LIST_PRIVACY,
  planDirectionsHref,
  planLegs,
  planListName,
  savePlanAsList,
} from "./plan";

const place = (id: string, lng: number, lat: number): PlaceResult =>
  ({
    id,
    name: `Place ${id}`,
    primary_category: "bar",
    categories: ["bar"],
    location: { coordinates: [lng, lat] },
  }) as unknown as PlaceResult;

const A = place("a", -89.384, 43.074);
const B = place("b", -89.38, 43.075);
const C = place("c", -89.377, 43.0765);

describe("planLegs", () => {
  test("one straight leg between each pair of stops, and their sum", () => {
    const { legs, total } = planLegs([A, B, C]);
    assert.equal(legs.length, 2);
    assert.ok(legs.every((m) => m > 0));
    assert.equal(
      total,
      legs.reduce((sum, m) => sum + m, 0),
    );
  });

  test("a single stop has no legs", () => {
    assert.deepEqual(planLegs([A]), { legs: [], total: 0 });
  });
});

describe("planDirectionsHref", () => {
  test("first stop is the origin, the last the destination, the rest waypoints in order", () => {
    const url = new URL(planDirectionsHref([A, B, C]) ?? "");
    assert.equal(url.searchParams.get("origin"), "43.074,-89.384");
    assert.equal(url.searchParams.get("destination"), "43.0765,-89.377");
    assert.equal(url.searchParams.get("waypoints"), "43.075,-89.38");
  });

  test("no stops, no link", () => {
    assert.equal(planDirectionsHref([]), null);
  });

  test("never more than ten stops", () => {
    const many = Array.from({ length: 14 }, (_, i) =>
      place(`p${i}`, -89 - i / 100, 43),
    );
    const url = new URL(planDirectionsHref(many) ?? "");
    assert.equal(url.searchParams.get("waypoints")?.split("|").length, 8);
    assert.equal(url.searchParams.get("destination"), "43,-89.09");
  });
});

type Call =
  | { kind: "create"; name: string; privacy: string; listType: string }
  | { kind: "add"; listId: string; ids: string[]; types: string[] }
  | { kind: "delete"; listId: string };

function fakeActions(created = "new-list", addFailures = 0) {
  const calls: Call[] = [];
  let failuresLeft = addFailures;
  return {
    calls,
    actions: {
      createList: async (name: string, privacy: string, listType: string) => {
        calls.push({ kind: "create", name, privacy, listType });
        return { success: true as const, tierListId: created };
      },
      addItems: async (
        listId: string,
        picks: readonly { id: string; entityType: string; band: number }[],
      ) => {
        calls.push({
          kind: "add",
          listId,
          ids: picks.map((p) => p.id),
          types: picks.map((p) => p.entityType),
        });
        if (failuresLeft > 0) {
          failuresLeft -= 1;
          return { success: false as const, error: "Couldn't add" };
        }
        return { success: true as const };
      },
      deleteList: async (listId: string) => {
        calls.push({ kind: "delete", listId });
        return { success: true as const };
      },
    },
  };
}

describe("savePlanAsList (the write path)", () => {
  test("creates one new private place list, then adds the stops in pick order", async () => {
    const { calls, actions } = fakeActions();
    const result = await savePlanAsList(
      [C, A, B],
      actions,
      new Date(2026, 11, 10),
    );
    assert.deepEqual(result, {
      ok: true,
      listId: "new-list",
      name: planListName(new Date(2026, 11, 10)),
    });
    assert.deepEqual(calls, [
      {
        kind: "create",
        name: planListName(new Date(2026, 11, 10)),
        privacy: PLAN_LIST_PRIVACY,
        listType: "place",
      },
      {
        kind: "add",
        listId: "new-list",
        ids: ["c", "a", "b"],
        types: ["place", "place", "place"],
      },
    ]);
  });

  test("no stops writes nothing", async () => {
    const { calls, actions } = fakeActions();
    const result = await savePlanAsList([], actions);
    assert.equal(result.ok, false);
    assert.deepEqual(calls, []);
  });

  test("the items go only to the list it just created, never another", async () => {
    const { calls, actions } = fakeActions("fresh");
    await savePlanAsList([A, B], actions);
    const adds = calls.filter((c) => c.kind === "add");
    assert.deepEqual(
      adds.map((c) => (c.kind === "add" ? c.listId : "")),
      ["fresh"],
    );
  });

  test("a failed create adds nothing", async () => {
    const calls: string[] = [];
    const result = await savePlanAsList([A], {
      createList: async () => ({ success: false as const, error: "No" }),
      addItems: async () => {
        calls.push("add");
        return { success: true as const };
      },
      deleteList: async () => ({ success: true as const }),
    });
    assert.deepEqual(result, { ok: false, error: "No" });
    assert.deepEqual(calls, []);
  });

  test("a stop picked twice is written once, and past ten is never written", async () => {
    const { calls, actions } = fakeActions();
    const many = Array.from({ length: 12 }, (_, i) => place(`p${i}`, -89, 43));
    await savePlanAsList([A, A, ...many], actions);
    const add = calls.find((c) => c.kind === "add");
    assert.ok(add && add.kind === "add");
    assert.equal(add.ids.length, 10);
    assert.equal(new Set(add.ids).size, 10);
    assert.equal(add.ids[0], "a");
  });

  test("F-119: a failed add says which list it made, and a retry fills that list", async () => {
    const { calls, actions } = fakeActions("made-once", 1);
    const on = new Date(2026, 11, 10);
    const failed = await savePlanAsList([A, B], actions, on);
    assert.equal(failed.ok, false);
    const made = failed.ok ? null : (failed.made ?? null);
    assert.deepEqual(made, { listId: "made-once", name: planListName(on) });
    const retried = await savePlanAsList([A, B], actions, on, made);
    assert.deepEqual(retried, {
      ok: true,
      listId: "made-once",
      name: planListName(on),
    });
    assert.equal(
      calls.filter((c) => c.kind === "create").length,
      1,
      "the retry makes no second list",
    );
    assert.deepEqual(
      calls.filter((c) => c.kind === "add").map((c) => c.listId),
      ["made-once", "made-once"],
    );
  });
});
