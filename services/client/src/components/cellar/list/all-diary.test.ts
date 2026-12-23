/** All bottles' Finished: a group of identical bottles is one entry each. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { test } from "node:test";

mock.module("../adapter", () => ({
  diaryEntry: (group: { bottleIds: string[] }) => ({
    cell: { item: { id: group.bottleIds[0], name: "Pils" }, bottle: {} },
    log: { count: 1, lastScore: 4, lastNote: "Crisp" },
  }),
}));

const { diaryEntriesOf } = await import("./all-diary");

test("latest finished first across groups; only the lead says what you logged", () => {
  const entries = diaryEntriesOf([
    {
      cellar: { id: "c1", name: "Home" },
      group: {
        bottleIds: ["a", "b"],
        bottleOpenAt: [null, "2026-01-01T00:00:00Z"],
        bottleEmptyAt: ["2026-06-01T00:00:00Z", "2026-02-01T00:00:00Z"],
      },
    },
    {
      cellar: { id: "c2", name: "Lake" },
      group: {
        bottleIds: ["c"],
        bottleOpenAt: [null],
        bottleEmptyAt: ["2026-04-01T00:00:00Z"],
      },
    },
  ] as never);
  assert.deepEqual(
    entries.map((e) => [e.id, e.cell.item.id, e.cellar.id, e.log?.lastNote]),
    [
      ["a", "a", "c1", "Crisp"],
      ["c", "c", "c2", "Crisp"],
      ["b", "b", "c1", undefined],
    ],
  );
  assert.equal(entries[2]?.openAt, "2026-01-01T00:00:00Z");
});
