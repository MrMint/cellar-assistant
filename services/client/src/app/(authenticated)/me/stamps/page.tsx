import type { Metadata } from "next";
import { AppBar } from "@/components/app/AppBar";
import { Page } from "@/components/app/Page";
import { MeStamps } from "@/components/user/MeStamps";

export const metadata: Metadata = { title: "Stamps" };

/**
 * `/me/stamps` (HOM-35, LST-22): opened from Me's "Stamps" row. Your
 * stamps, then the Palate Passport and its badges.
 */
export default function MeStampsPage() {
  return (
    <Page>
      <AppBar
        title={<h1 className="t-head truncate text-ink">Stamps</h1>}
        parent="/me"
      />
      <MeStamps />
    </Page>
  );
}
