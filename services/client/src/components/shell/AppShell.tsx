import { Suspense } from "react";
import { AppShell as AppChrome } from "@/components/app/AppShell";
import { ShellViewerProvider } from "@/components/app/overlays/ShellViewer";
import { InstallPwaDialog } from "@/components/common/InstallPwaDialog";
import { AiJobWatcher } from "@/components/home/AiJobWatcher";
import { ApiUrqlProvider } from "@/components/providers/ApiUrqlProvider";
import { ModalPointerGuard } from "./ModalPointerGuard";

/**
 * The signed-in shell: the GraphQL client, the install prompt and the app
 * chrome (`app/AppShell` — `TabBar` on phones, `SideRail` from `md`, and the
 * inner scroller between them).
 *
 * Its own component, rather than markup inside `(authenticated)/layout.tsx`,
 * because a second place needs it: the root `not-found.tsx`, which handles
 * URLs that match no route at all and so renders outside that layout. With
 * the shell there too, a signed-in viewer on a dead link keeps the tab bar
 * (D24) instead of landing on a bare page with no way back.
 *
 * It renders nothing that depends on the request, so it is part of every
 * route's static shell (Cache Components): the tab bar and rail paint on a
 * cold launch before the session resolves. The viewer's name and picture for
 * the Me avatar (KIT § 2) arrive later through `viewerFeed`, a
 * `ShellViewerFeed` the `(authenticated)` layout streams in behind its own
 * Suspense boundary; until then the avatar is the neutral one, at the same
 * size. Edit profile and Sign out live on the `/me` hub (D1).
 */
export function AppShell({
  children,
  viewerFeed,
}: {
  children: React.ReactNode;
  /** Streams the signed-in viewer to the Me avatar; omitted on the not-found pages. */
  viewerFeed?: React.ReactNode;
}) {
  return (
    <ApiUrqlProvider>
      <ShellViewerProvider>
        <AppChrome>{children}</AppChrome>
        {viewerFeed}
      </ShellViewerProvider>
      {/* Both read the pathname, which is unknown while a dynamic route's
          shell prerenders, so each streams in its own boundary (Cache
          Components). Neither draws anything until it has something to say. */}
      <Suspense fallback={null}>
        <InstallPwaDialog />
      </Suspense>
      <ModalPointerGuard />
      {/* X10: polls the viewer's AI work while it runs and toasts what
          finishes, wherever the person has gone. */}
      <Suspense fallback={null}>
        <AiJobWatcher />
      </Suspense>
    </ApiUrqlProvider>
  );
}
