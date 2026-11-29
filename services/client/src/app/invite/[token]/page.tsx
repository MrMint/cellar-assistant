import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Page } from "@/components/app/Page";
import { InviteHero } from "@/components/share/InviteHero";
import { InviteView } from "@/components/share/InviteView";
import { FriendInvitePreviewQuery } from "@/components/share/queries";
import { ShareFrame } from "@/components/share/ShareFrame";
import { AppShell } from "@/components/shell/AppShell";
import { isNotFound, unwrapResult } from "@/lib/api/result";
import { anonymousApiQuery } from "@/lib/api/urql-anonymous";
import { apiServerQuery } from "@/lib/api/urql-server";
import { invitePath } from "@/lib/share/routes";
import { getOptionalServerUser } from "@/utilities/auth-server";

/**
 * Cache Components still prerenders this segment's shell; `false` only opts
 * it out of the static-shell and instant-navigation validation (bundled docs:
 * route-segment-config/instant.md, "Disabling static shell validation").
 * Needed for the dynamic-param routes under it: nuqs's NavigationSpy and
 * Speed Insights (root layout) call useParams/usePathname inside their own
 * Suspense, but the build's check does not see those boundaries in the
 * component stack and fails the route. `lib/dev-checks/segment-config.test.ts`
 * pins the three segments that carry it.
 */
export const instant = false;

type Props = { params: Promise<{ token: string }> };

const loadPreview = async (token: string, signedIn: boolean) => {
  const variables = { token };
  const data = signedIn
    ? await apiServerQuery(FriendInvitePreviewQuery, variables)
    : await anonymousApiQuery(FriendInvitePreviewQuery, variables);
  return unwrapResult(data.friendInvitePreview, "FriendInvitePreview");
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const result = await loadPreview(token, false);
  const base: Metadata = { robots: { index: false, follow: false } };
  if (!result.ok) return { ...base, title: "Invite" };
  const title = `${result.data.inviterDisplayName} invited you to Cellar Assistant`;
  return {
    ...base,
    // Already names the app: no template suffix (X21).
    title: { absolute: title },
    description:
      "Become friends to see each other's cellars, rankings and check-ins.",
    openGraph: { title, siteName: "Cellar Assistant", type: "website" },
  };
}

/**
 * `/invite/<token>` (X17) — public, signed in or out.
 *
 * Signed out (Shell-Entry): who invited you, and Join into sign-up, which
 * comes back here (D19, `returnTo`). Signed in: the same, with Accept (or
 * why there is nothing to do), inside the app shell. A link that
 * was reset or never existed is the invite's own not-found page.
 */
async function InvitePageContent({ params }: Props) {
  const { token: raw } = await params;
  const token = raw;
  const viewer = await getOptionalServerUser();
  const result = await loadPreview(token, viewer !== null);
  if (!result.ok) {
    if (isNotFound(result.error)) notFound();
    throw new Error(result.error.message);
  }
  const preview = result.data;

  if (viewer === null || preview.status === "SIGNED_OUT") {
    return (
      <ShareFrame
        canonicalPath={invitePath(token)}
        pitch={`Join to be friends with ${preview.inviterDisplayName}.`}
        cta="Join"
      >
        <InviteHero
          name={preview.inviterDisplayName}
          avatarUrl={preview.inviterAvatarUrl}
          state="SIGNED_OUT"
        />
      </ShareFrame>
    );
  }

  return (
    <AppShell>
      <Page>
        <InviteView
          token={token}
          inviterDisplayName={preview.inviterDisplayName}
          inviterAvatarUrl={preview.inviterAvatarUrl}
          status={preview.status}
        />
      </Page>
    </AppShell>
  );
}

/** Request-time from the top, so it streams behind Suspense (Cache Components). */
export default function InvitePage(
  props: Parameters<typeof InvitePageContent>[0],
) {
  return (
    <Suspense fallback={null}>
      <InvitePageContent {...props} />
    </Suspense>
  );
}
