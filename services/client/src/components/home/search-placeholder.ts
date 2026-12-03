/**
 * Home's search field words, in a module with no `"use client"` directive: the
 * server-rendered `TodayShell` (Home's loading shell) reads it as well as the
 * client `TodayHeader`, and a server module reading a constant out of a client
 * module gets a client reference, not the string
 * (`src/lib/dev-checks/client-boundary.ts`, rule 1).
 */

/** The search field's words, drawn and loading alike. */
export const SEARCH_PLACEHOLDER = "Bottles, places, lists";
