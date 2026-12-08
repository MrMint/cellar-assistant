import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Page } from "@/components/app/Page";
import { MenuScanResults } from "@/components/map/scanning/MenuScanResults";
import { MenuLineSkeleton } from "@/components/map/scanning/ScanSteps";

export const metadata: Metadata = { title: "Menu scan" };

interface ScanDetailsPageProps {
  params: Promise<{
    scanId: string;
  }>;
}

/**
 * `/map/scans/[scanId]` — a menu scan's lines (Places-Menus). The shell's
 * `<main data-app-scroller>` scrolls this page and supplies its gutter (D26).
 */
export default async function ScanDetailsPage({
  params,
}: ScanDetailsPageProps) {
  const { scanId } = await params;

  if (!scanId) {
    notFound();
  }

  return (
    <Suspense
      fallback={
        // Inside Page, as the loaded page is, so the skeleton keeps the
        // page's column and gutter (PLC-46).
        <Page data-slot="scan-skeleton">
          <MenuLineSkeleton />
        </Page>
      }
    >
      <MenuScanResults scanId={scanId} />
    </Suspense>
  );
}
