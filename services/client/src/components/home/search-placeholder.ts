/**
 * Home's search field words, in a module with no `"use client"` directive: the
 * server-rendered `TodayShell` (Home's loading shell) reads it as well as the
 * client `TodayHeader`, and a server module reading a constant out of a client
 * module gets a client reference, not the string
 * (`src/lib/dev-checks/client-boundary.ts`, rule 1).
 */

/** The search field's words, drawn and loading alike (HOM-7: a mixed group is items). */
export const SEARCH_PLACEHOLDER = "Items, places, lists";

/** The field's name for a screen reader (Landing a11y table). */
export const SEARCH_LABEL = "Search items, places, lists";
