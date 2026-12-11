import type { Metadata } from "next";
import { CellarsIndex } from "@/app/(authenticated)/cellars/(list)/CellarsIndex";
import { AddCellarClient } from "@/components/cellar/AddCellarClient";

export const metadata: Metadata = { title: "New cellar" };

/**
 * `/cellars/add` on a cold load (Cellars-desktop `index-new`, DSA-71, L22):
 * the Cellars index with the New cellar dialog open over it, as the index's
 * own New cellar opens it by state. Closing it goes back, or to `/cellars`.
 *
 * Privacy is the SDL's `PermissionType`, whose three values the form knows
 * at compile time, so there is nothing to fetch for the form here.
 */
export default function AddCellar() {
  return (
    <>
      <CellarsIndex />
      <AddCellarClient />
    </>
  );
}
