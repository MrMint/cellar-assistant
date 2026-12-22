/**
 * The cellar list's grid, in a module with no `"use client"` directive: the
 * server-rendered `EmptyShelf` reads it as well as the client `ListBody`, and a
 * server module reading a constant out of a client module gets a client
 * reference, not the string (`src/lib/dev-checks/client-boundary.ts`, rule 1).
 */

/**
 * The grid columns rule (KIT § 3): two on a phone, ⌊(w+16)/200⌋ from `md`.
 * Dense, so a single tile fills the gap a wide note tile leaves (CELLAR-3).
 */
export const LIST_GRID_CLASS =
  "grid grid-flow-dense grid-cols-2 gap-4 md:grid-cols-[repeat(auto-fill,minmax(184px,1fr))]";
