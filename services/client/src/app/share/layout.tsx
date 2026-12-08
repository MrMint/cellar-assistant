import type { Metadata } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { ThemeFallback } from "@/components/share/ThemeFallback";
import { requestOrigin } from "@/lib/share/origin";

/**
 * The share pages are blocking, on purpose: each reads its row before any
 * Suspense boundary, so a private and a missing link both answer the same
 * real 404 before anything streams (D24; bundled docs 02-guides/streaming.md,
 * "Status codes"). `false` opts them out of Cache Components' static-shell
 * validation, which a blocking route would otherwise fail
 * (route-segment-config/instant.md, "Disabling static shell validation").
 * `lib/dev-checks/segment-config.test.ts` pins the segments that carry it.
 */
export const instant = false;

/**
 * The public share pages (X17). No app shell — `ShareFrame` is each page's
 * chrome — and a `metadataBase` from the request, so the link-preview card
 * each page carries (`opengraph-image`) is an absolute URL on the host the
 * link was opened on. Nothing here is indexed: these are links between
 * people, not a catalogue for search engines.
 */
export async function generateMetadata(): Promise<Metadata> {
  const origin = requestOrigin(await headers());
  return {
    ...(origin === null ? {} : { metadataBase: new URL(origin) }),
    robots: { index: false, follow: false },
  };
}

export default function ShareLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* FI3-19: a gone link's or a redirect's client-built <html>. */}
      <ThemeFallback />
      {children}
    </>
  );
}
