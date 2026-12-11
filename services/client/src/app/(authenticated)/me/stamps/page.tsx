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
        // F-69 (WALK-B-22): AppBar's own title, the pushed page's 28/32 light.
        title="Stamps"
        parent="/me"
      />
      <MeStamps />
    </Page>
  );
}
