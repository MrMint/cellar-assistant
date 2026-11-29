import { type NextRequest, NextResponse } from "next/server";
import { itemTypeFromSegment } from "./components/item-api/itemTypes";
import { authOrigin } from "./lib/api/config";
import { checkSession, SESSION_CHECKED_COOKIE } from "./lib/api/session-check";
import {
  authCookieHeader,
  hasSessionCookie,
  parseCookieHeader,
} from "./lib/api/session-cookie";
import { REQUEST_PATH_HEADER, requestPathOf } from "./lib/auth/request-path";
import { OFFLINE_PATH } from "./lib/pwa/offline";
import {
  inviteExists,
  inviteTokenOf,
  isDocumentRequest,
  shareExists,
  shareTargetOfPublicPath,
  UNAVAILABLE,
} from "./lib/share/proxy-status";
import {
  isPublicSharePath,
  publicPath,
  shareTargetOf,
} from "./lib/share/routes";
import { HOME_PATH } from "./utilities/sanitize-return-to";

/**
 * The signed-in gate, in front of every page.
 *
 * Next 16 renamed `middleware.ts` to `proxy.ts`; this is that file. It is a
 * presence check on better-auth's session cookie. The session itself is resolved by the actors app.
 *
 * **One exception: the daily session check.** better-auth re-issues its
 * session cookie with a fresh 7-day `Max-Age` on the first session read after
 * a day, and a server component cannot set a cookie — so a viewer whose pages
 * only ever render server-side never received the re-issue, and was signed
 * out seven days after signing in. Once a day per browser (a
 * `cellar.session_checked` marker cookie), a request that carries a session
 * cookie reads `/get-session` here and relays the re-issued session cookies
 * onto the response. It fails open and never redirects; see
 * `lib/api/session-check.ts`. This runs on Node (Next 16's only proxy
 * runtime), so `AUTH_PROXY_SECRET` is read from `process.env` at request time
 * and is never in a bundle.
 *
 * **This is a cheap negative check, not authentication.** A cookie can be
 * present and the session behind it revoked, and only the actors app can say.
 * Every page behind here still authenticates: the `(authenticated)` layout
 * calls `getServerUser()`, which resolves the session and redirects when it
 * comes back null, and `services/api` refuses a request whose JWT does not verify.
 * The gate exists to turn a signed-out page load into one redirect instead of a
 * render that fetches, fails and redirects.
 *
 * **Shared links (X17).** A signed-out request for a page that can be shared —
 * `/tier-lists/<id>`, `/recipes/<id>`, `/wines/<id>` and the other item pages
 * (`lib/share/routes.ts`) — is *rewritten*, not redirected, to its public
 * `/share/…` page: the browser keeps the canonical URL, the page decides what
 * is public (PUBLIC only, through the API's anonymous `shared*` reads), and its
 * sign-up button comes back to that same URL. `/share/…` and `/invite/…` are
 * public outright, so a link-preview crawler can fetch the cards under them.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const path = request.nextUrl.pathname;

  // Public routes and static files.
  if (
    path.startsWith("/_next") ||
    path.startsWith("/sign-in") ||
    path.startsWith("/sign-up") ||
    path === OFFLINE_PATH ||
    path.includes(".") // Static files
  ) {
    return NextResponse.next();
  }

  const cookies = parseCookieHeader(request.headers.get("cookie"));
  const signedIn = hasSessionCookie(cookies);
  const document = isDocumentRequest(request.headers, request.method);

  if (isPublicSharePath(path)) {
    // A page load of a link that is gone answers a real 404 (D24).
    if (document) {
      const token = inviteTokenOf(path);
      if (token !== null && (await inviteExists(token)) === false) {
        return rewriteTo(request, UNAVAILABLE.invite);
      }
      // A signed-in viewer is redirected to the real page by the share
      // page itself, where friends-only things are theirs to see.
      const target = signedIn ? null : shareTargetOfPublicPath(path);
      if (target !== null && (await shareExists(target)) === false) {
        return rewriteTo(request, UNAVAILABLE.share);
      }
    }
    return NextResponse.next();
  }

  // `/add/<type>` for a type that does not exist: decided from the URL alone.
  const addType = /^\/add\/([^/]+)\/?$/.exec(path)?.[1];
  if (
    document &&
    addType !== undefined &&
    `/add/${addType}` !== UNAVAILABLE.addItem &&
    itemTypeFromSegment(addType) === null
  ) {
    return rewriteTo(request, UNAVAILABLE.addItem);
  }
  if (signedIn) {
    // The path, for `getServerUser()`'s redirect if the session behind this
    // cookie turns out to be over (`lib/auth/request-path.ts`).
    const forwarded = new Headers(request.headers);
    forwarded.set(REQUEST_PATH_HEADER, requestPathOf(request.nextUrl));
    const response = NextResponse.next({ request: { headers: forwarded } });
    if (cookies.some((cookie) => cookie.name === SESSION_CHECKED_COOKIE)) {
      return response;
    }
    // Appended as raw headers, one per cookie, never through
    // `response.cookies`: that API re-serialises its own map over the whole
    // `set-cookie` header and would drop better-auth's values, whose
    // attributes have to pass through verbatim.
    for (const setCookie of await checkSession({
      authOrigin: authOrigin(),
      cookieHeader: authCookieHeader(cookies) ?? "",
      secure: request.nextUrl.protocol === "https:",
    })) {
      response.headers.append("set-cookie", setCookie);
    }
    // It may carry somebody's session cookie: no shared cache keeps it.
    response.headers.set("cache-control", "no-store");
    return response;
  }

  const shared = shareTargetOf(path);
  if (shared !== null) {
    if (document && (await shareExists(shared)) === false) {
      return rewriteTo(request, UNAVAILABLE.share);
    }
    const target = new URL(publicPath(shared), request.url);
    target.search = request.nextUrl.search;
    return NextResponse.rewrite(target);
  }

  const signInUrl = new URL("/sign-in", request.url);
  const returnTo = request.nextUrl.pathname + request.nextUrl.search;
  // Only pass returnTo when it is not where sign-in lands anyway (X01: `/`).
  if (returnTo !== HOME_PATH) {
    signInUrl.searchParams.set("returnTo", returnTo);
  }
  return NextResponse.redirect(signInUrl);
}

/**
 * Serve one of the pages that prerender as a 404, keeping the URL: under
 * Cache Components a request-time `notFound()` can no longer change the
 * status (`lib/share/proxy-status.ts`).
 */
function rewriteTo(request: NextRequest, path: string): NextResponse {
  return NextResponse.rewrite(new URL(path, request.url));
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - sign-in, sign-up (auth pages)
     * - ~offline (the service worker's offline fallback, which it precaches
     *   with whatever session the browser has — or none — so it must never
     *   redirect; see `OFFLINE_PATH` in `src/lib/pwa/offline.ts`)
     * - api/auth, api/graphql (the proxies to Loki)
     *
     * The two `api/` exclusions are load-bearing and guarded by
     * `src/lib/api/proxy-matcher.test.ts`. `/api/auth/*` is how a viewer
     * *becomes* signed in — gating it on being signed in already is a deadlock —
     * and `/api/graphql` must answer 401 to its caller rather than 302 to an
     * HTML page, which is not something a GraphQL client can parse.
     */
    "/((?!_next/static|_next/image|favicon.ico|api/auth|api/graphql|sign-in|sign-up|~offline).*)",
  ],
};
