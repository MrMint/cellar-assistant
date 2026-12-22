import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ShellViewerFeed } from "@/components/app/overlays/ShellViewer";
import { Page } from "@/components/app/Page";
import { InviteHero } from "@/components/share/InviteHero";
import { InviteView } from "@/components/share/InviteView";
import { FriendInvitePreviewQuery } from "@/components/share/queries";
import { ShareFrame } from "@/components/share/ShareFrame";
import { AppShell } from "@/components/shell/AppShell";
import { MyProfileQuery } from "@/components/user/fragments";
import { isNotFound, unwrapResult } from "@/lib/api/result";
import { anonymousApiQuery } from "@/lib/api/urql-anonymous";
import { apiServerQuery } from "@/lib/api/urql-server";
import { invitePath } from "@/lib/share/routes";
import { getOptionalServerUser } from "@/utilities/auth-server";

/**
 * Blocking, on purpose: the page reads the invite before any Suspense
 * boundary, so a reset or unknown link answers a real 404 before anything
 * streams (bundled docs 02-guides/streaming.md, "Status codes"). `false`
 * opts the route out of Cache Components' static-shell validation, which a
 * blocking route would otherwise fail (route-segment-config/instant.md).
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

/** Your name and picture as saved now; null leaves the session's copy. */
const loadProfile = () =>
  apiServerQuery(MyProfileQuery)
    .then((data) => data.me?.profile ?? null)
    .catch((error: unknown) => {
      console.error("Viewer profile read failed:", error);
      return null;
    });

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
export default async function InvitePage({ params }: Props) {
  const { token: raw } = await params;
  const token = raw;
  const viewer = await getOptionalServerUser();
  const [result, profile] = await Promise.all([
    loadPreview(token, viewer !== null),
    viewer === null ? null : loadProfile(),
  ]);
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

  // START-9: the page asks for a name when yours is still a code, so the
  // shell has to be told who you are, as the signed-in layout tells it.
  const { displayName, avatarUrl } = profile ?? viewer;
  return (
    <AppShell
      viewerFeed={
        <ShellViewerFeed displayName={displayName} avatarUrl={avatarUrl} />
      }
    >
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
