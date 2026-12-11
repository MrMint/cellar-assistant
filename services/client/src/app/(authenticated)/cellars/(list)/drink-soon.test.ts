/**
 * F-73 (QACHECK-1): a Drink soon row's name starts with its visible text,
 * the title then the meta, as one run, so voice control matches it.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { soonRowLabel } from "./drink-soon";

describe("soonRowLabel (F-73)", () => {
  test("the name is the visible title and meta, in order, as one run", () => {
    const row = {
      title: "2011 López de Heredia Viña Tondonia Blanco Reserva",
      meta: "Sealed · ended Jan 2016",
    };
    const visible = `${row.title} ${row.meta}`;
    assert.ok(soonRowLabel(row).startsWith(visible), soonRowLabel(row));
  });
});
