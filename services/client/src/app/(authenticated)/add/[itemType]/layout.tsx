import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { itemTypeFromSegment } from "@/components/item-api/itemTypes";

/**
 * The 404 for an unknown type segment (`/add/wine`), decided here because a
 * layout renders outside its own segment's `loading.tsx`: the page's own
 * `notFound()` would now arrive inside an already-sent 200. The check reads
 * the URL alone, so it does not hold up the shell.
 */
export default async function AddItemTypeLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ itemType: string }>;
}) {
  if (itemTypeFromSegment((await params).itemType) === null) notFound();
  return children;
}
