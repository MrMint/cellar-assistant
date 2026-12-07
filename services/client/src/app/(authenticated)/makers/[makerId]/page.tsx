import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Maker" };

/** Lead stub (phase 5A, L19/L24): stream `feed` replaces this. */
export default async function MakerPage({
  params,
}: {
  params: Promise<{ makerId: string }>;
}) {
  const { makerId } = await params;
  redirect(`/brands/${encodeURIComponent(makerId)}`);
}
