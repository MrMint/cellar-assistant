import type { Metadata } from "next";
import { SharedNotFound } from "@/components/share/SharedNotFound";

export const metadata: Metadata = { title: "Not found" };

/**
 * A list's link that is missing or not public (Social-Lists shared-gone,
 * LST-68): the board names the list, "Can't open this list". One message
 * for both cases (D24).
 */
export default function SharedListNotFound() {
  return <SharedNotFound noun="list" />;
}
