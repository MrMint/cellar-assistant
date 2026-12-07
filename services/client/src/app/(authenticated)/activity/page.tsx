import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Activity" };

/** Lead stub (phase 5A, L24): stream `feed` lands the mixed Activity page here. */
export default function ActivityPage() {
  redirect("/");
}
