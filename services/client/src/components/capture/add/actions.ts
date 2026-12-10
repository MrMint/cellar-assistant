"use server";

import { loadAddableCellars } from "../addable-cellars";
import type { AddableCellar } from "../CellarPicker";

/**
 * The desktop Add dialog's cellars (L22): the same read `/add` makes on the
 * server, as the signed-in viewer. Only cellars the viewer may add to come
 * back (creator or co-owner), so the dialog can never offer a friend's.
 */
export async function addableCellarsAction(): Promise<AddableCellar[]> {
  return loadAddableCellars();
}
