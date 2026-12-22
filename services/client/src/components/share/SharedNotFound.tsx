"use client";

import { Wine as Mark } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ICON_STROKE, Unlink } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { MainContent } from "@/components/app/main-content";
import { APP_PITCH } from "@/components/shell/shell-copy";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/api/auth-client";
import { withReturnTo } from "@/utilities/sanitize-return-to";

export type SharedNoun = "list" | "page";

/** A list's link, canonical or public, names the list (shared-gone). */
export const sharedNounOf = (path: string): SharedNoun =>
  /^\/(share\/)?tier-lists\//.test(path) ? "list" : "page";

const noSubscribe = () => () => {};

/**
 * D24's one message, on a public page (Social-Lists shared-gone, LST-68):
 * "Can't open this list", the same for a list that is gone and one that is
 * private (CROSS-LOT). ShareFrame's top bar with its Sign in (outlined,
 * FR-1) is the way on: signing in and coming straight back here, because
 * something shared with the viewer as a friend is missing on the public page
 * and present once they are signed in. Under it, the broken-link glyph in a
 * disc, the title in the large light style, the one line, and what the app is
 * (START-30: a stranger may never have heard of it). Also the root not-found
 * page when nobody is signed in.
 *
 * XB-4: with no session it says so, and offers Sign in under the words too:
 * it may be your own list, opened after your session ended. That is the same
 * for a list that is gone and one that is private, and never said to someone
 * who is signed in, or whose session couldn't be read.
 *
 * `returnTo` is read from the address bar after mount. A not-found page is
 * not handed its route's params, and under the proxy's rewrite the address
 * bar holds the canonical URL (`/tier-lists/<id>`) while the server rendered
 * `/share/…`; reading it on the server would be the rewritten path, and
 * reading it during render would mismatch hydration. Until then the link is
 * plain `/sign-in`, which works too.
 */
export function SharedNotFound({
  noun: given,
}: {
  /** What the link opened; by default read from the address bar. */
  noun?: SharedNoun;
}) {
  const [here, setHere] = useState<string | null>(null);
  useEffect(() => {
    setHere(`${window.location.pathname}${window.location.search}`);
  }, []);
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    let live = true;
    void authClient.getSession().then(
      ({ data, error }) => {
        if (live) setSignedOut(error === null && data === null);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  // The proxy rewrites a gone link to `/share/unavailable` and keeps the
  // canonical URL in the address bar; a gone link's page is built on the
  // client (Next's error document), so this reads the right word at once.
  const read = useSyncExternalStore(
    noSubscribe,
    () => sharedNounOf(window.location.pathname),
    () => "page" as const,
  );
  const noun = given ?? read;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      <header className="flex min-h-14 flex-none items-center justify-between gap-3 border-b border-hair pr-1.5 pl-4">
        <span className="flex items-center gap-2">
          <span
            aria-hidden
            className="flex size-7 items-center justify-center rounded-md bg-raised"
          >
            <Mark strokeWidth={ICON_STROKE} className="size-4 text-act-ink" />
          </span>
          <span className="t-head text-ink">Cellar Assistant</span>
        </span>
        <Button asChild variant="outline">
          <Link href={withReturnTo("/sign-in", here)} underline="none">
            Sign in
          </Link>
        </Button>
      </header>
      {/* The page's main, so it is the skip link's target too (X21). */}
      <MainContent className="flex min-w-0 flex-1 flex-col">
        <div
          data-slot="shared-gone"
          className="flex flex-col items-center gap-3 px-6 pt-24 pb-8 text-center"
        >
          <span
            aria-hidden
            className="mb-1 flex size-24 items-center justify-center rounded-full bg-card"
          >
            <Unlink strokeWidth={ICON_STROKE} className="size-9 text-glyph" />
          </span>
          <h1 className="t-title m-0 max-w-[420px] font-light text-ink">
            Can’t open this {noun}
          </h1>
          <p className="t-body m-0 max-w-[420px] text-ink-2">
            {signedOut
              ? `You’re signed out. If this ${noun} is yours or shared with you, sign in to see it.`
              : "It’s gone, or it isn’t shared with you."}
          </p>
          {signedOut && (
            <Button asChild>
              <Link href={withReturnTo("/sign-in", here)} underline="none">
                Sign in
              </Link>
            </Button>
          )}
          <p className="t-cap m-0 max-w-[420px] text-ink-2">{APP_PITCH}</p>
        </div>
      </MainContent>
    </div>
  );
}
