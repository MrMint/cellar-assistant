import type { Metadata } from "next";
import { notFound } from "next/navigation";

/**
 * The proxy's rewrite target for a link it already knows is gone
 * (`lib/share/proxy-status.ts`). It calls `notFound()` while it prerenders,
 * which is the one way a 404 status survives Cache Components' shell: the
 * status is part of the prerender, so it is sent before any byte. The page
 * shown is this segment's own not-found page.
 */
export const metadata: Metadata = { title: "Not found" };

export default function Unavailable(): never {
  notFound();
}
