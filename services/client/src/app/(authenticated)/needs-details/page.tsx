import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { cellarParam } from "@/components/drafts/load";

/**
 * L1: Needs details folded into To finish (RA-1, RA-11). `/needs-details`
 * (and `?cellar=<id>`) is kept only as a door to `/to-finish`, so old links
 * and bookmarks land on the one list.
 */
export const metadata: Metadata = { title: "To finish" };

export default async function NeedsDetailsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const cellarId = cellarParam((await searchParams).cellar);
  redirect(cellarId === null ? "/to-finish" : `/to-finish?cellar=${cellarId}`);
}
