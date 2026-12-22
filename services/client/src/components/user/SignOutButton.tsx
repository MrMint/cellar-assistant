"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { notify } from "@/components/app/notify";
import { useNavigate } from "@/components/app/useNavigate";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/api/auth-client";
import { completeSignOut } from "@/lib/auth/sign-out";
import { forgetKeptDrafts } from "@/lib/drafts/use-kept-draft";
import { feedback } from "@/lib/feedback";
import { purgeUserCaches } from "@/lib/pwa/purge-caches";
import { cn } from "@/lib/utils";

/**
 * Sign out, an outlined button at the foot of the Me hub (Shell-Home Me,
 * scrolled; HOM-38, A42). No confirm (RA-20): signing out loses nothing.
 * While it goes it reads "Signing out" beside a spinner (Home-desktop
 * `me-signout`).
 *
 * Sign out of **better-auth**, which is the system `/sign-in` signs viewers
 * into. It has to be a browser `fetch` rather than a server action, for the
 * same reason `SignInApiClient` does: the session cookie is set and cleared by
 * `Set-Cookie` on the response the *browser* receives, and a server action
 * would have to forward that header by hand. `completeSignOut` then does the
 * thing only the server can do (drop the router cache's signed-in render).
 *
 * Then the service worker's caches: they hold pages, RSC payloads and
 * photos rendered for this viewer, and would otherwise outlive the session
 * on a shared device (`@/lib/pwa/purge-caches`). Only after the session is
 * really gone — a failed sign-out keeps the viewer signed in, and their
 * cache with them — but straight after it, ahead of `completeSignOut`: a
 * server action that fails (a dropped connection, a redeploy) must not
 * leave a signed-out device holding the last viewer's pages. `/sign-in`
 * purges once more when it mounts (`usePurgeUserCachesOnMount`), which
 * also catches anything an in-flight request wrote back meanwhile.
 */
export function SignOutButton({ className }: { className?: string }) {
  const router = useRouter();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);

  const handleSignOut = async () => {
    setPending(true);
    try {
      const { error } = await authClient.signOut();
      if (error !== null) {
        console.error("Sign out failed:", error.message);
        notify("Couldn't sign out. Try again.", { tone: "error" });
        setPending(false);
        return;
      }
      // Here and not in the purge below, which /sign-in also runs for someone
      // whose session merely ended: their drafts must still be there.
      forgetKeptDrafts();
      await purgeUserCaches();
      // Best effort, and it must not keep the viewer here: the session
      // cookie is already gone, so the proxy answers this server action's
      // POST with a redirect to /sign-in and the action rejects ("An
      // unexpected response was received from the server") whenever it runs
      // from a gated page — which /me is. `router.refresh()` below drops the
      // signed-in router cache either way.
      try {
        await completeSignOut();
      } catch (error) {
        console.warn("completeSignOut failed after sign-out:", error);
      }
    } catch (error) {
      console.error("Sign out failed:", error);
      notify("Couldn't sign out. Try again.", { tone: "error" });
      setPending(false);
      return;
    }
    // `replace`, so Back does not walk into a signed-in page that no longer
    // has a session behind it.
    navigate.replace("/sign-in");
    router.refresh();
  };

  return (
    <Button
      type="button"
      variant="outline"
      disabled={pending}
      aria-busy={pending || undefined}
      onPointerDown={() => feedback("press", { phase: "down" })}
      onPointerUp={() => feedback("press", { phase: "up" })}
      onClick={() => void handleSignOut()}
      className={cn("w-full", className)}
    >
      {pending && <Spinner aria-hidden className="text-ink-3" />}
      {pending ? "Signing out" : "Sign out"}
    </Button>
  );
}
