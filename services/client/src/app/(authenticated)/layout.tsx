import { Suspense } from "react";
import { ShellViewerFeed } from "@/components/app/overlays/ShellViewer";
import { TimeZoneSync } from "@/components/cellar/TimeZoneSync";
import { AppShell } from "@/components/shell/AppShell";
import { MyProfileQuery } from "@/components/user/fragments";
import { apiServerQuery } from "@/lib/api/urql-server";
import { getServerUser } from "@/utilities/auth-server";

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

/**
 * The signed-in shell, and the one GraphQL client behind every page in it.
 *
 * One provider here covers every authenticated route with one cache. A
 * provider per route group would mean **a separate client (and therefore a
 * separate graphcache) per group**, so a mutation on one page could not update
 * a normalised entity another page had cached. Nothing
 * outside this group queries GraphQL — `/sign-in`, `/sign-up`, `/` and
 * `/~offline` talk to better-auth over plain `fetch`, if at all — which is why
 * this sits on the group rather than on the root layout, where it would put a
 * client on the sign-in page for nothing.
 *
 * The markup is `AppShell`, shared with the root `not-found.tsx` so an
 * unmatched URL keeps the tab bar too. This group's own `not-found.tsx` and
 * `error.tsx` render inside it.
 *
 * **Static shell (Cache Components).** The layout itself awaits nothing, so
 * the shell, the tab bar and rail, and each page's `loading.tsx` skeleton
 * prerender and paint at once on a cold launch and on every navigation. The
 * session is read inside `ViewerGate`, behind its own Suspense boundary
 * (fallback: nothing; the Me avatar stays the neutral one, at the same size,
 * until the feed speaks). A top-level await here would hold every page in the
 * group behind the session read (bundled docs: 02-guides/
 * authentication-with-cache-components.md, "Push dynamic access down").
 *
 * **The auth gate.** `proxy.ts` redirects a request with no session cookie
 * before anything renders. A cookie whose session is no longer valid gets
 * here, and `getServerUser()` in `ViewerGate` redirects it to `/sign-in`
 * (carrying `returnTo`) as the boundary streams in. The pages' own reads go
 * out with no token in that case, so nothing private renders meanwhile.
 */
export default function AuthenticatedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AppShell
      viewerFeed={
        <>
          <TimeZoneSync />
          <Suspense fallback={null}>
            <ViewerGate />
          </Suspense>
        </>
      }
    >
      {children}
    </AppShell>
  );
}

/**
 * The session gate, and the viewer's name and picture for the Me avatar and
 * Home's greeting. Both come from the profile: the session is a signed copy
 * up to a minute old, so a name just saved read as the old one (PEOPLE-3).
 * If the profile can't be read, the session's copy stands in.
 */
async function ViewerGate() {
  const user = await getServerUser();
  const profile = await apiServerQuery(MyProfileQuery)
    .then((data) => data.me?.profile ?? null)
    .catch((error: unknown) => {
      console.error("Viewer profile read failed:", error);
      return null;
    });
  const viewer = profile ?? user;
  return (
    <ShellViewerFeed
      displayName={viewer.displayName}
      avatarUrl={viewer.avatarUrl}
    />
  );
}
