/** Writes `packages/board-harness/assets/cellar-200.csv` from `many.ts`, which is its source. */
import { writeFileSync } from "node:fs";
import { importCsv, importFile } from "./many.ts";

if (import.meta.main)
  writeFileSync(
    new URL(
      "../../../../../packages/board-harness/assets/cellar-200.csv",
      import.meta.url,
    ),
    importCsv(importFile().rows),
  );
