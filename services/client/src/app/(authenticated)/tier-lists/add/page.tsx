import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "New list" };

/**
 * `/tier-lists/add` — New list is a sheet over the index (LST-73,
 * Social-Lists new-typing), so a link or a cold open lands on the index
 * with the sheet open.
 */
export default function AddTierListPage() {
  redirect("/tier-lists?new=1");
}
