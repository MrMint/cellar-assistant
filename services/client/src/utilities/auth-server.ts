import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  getApiToken,
  getServerSession,
  verifiedViewerId,
} from "@/lib/api/auth-server";
import { REQUEST_PATH_HEADER } from "@/lib/auth/request-path";
import { withReturnTo } from "@/utilities/sanitize-return-to";

/**
 * The viewer, for server components that only need identity.
 *
 * `getServerSession()` is the only source. Accounts imported in the 2026-10
 * migration kept their uuids, so `ServerUser.id` means the same thing it always
 * did.
 *
 * A page that is going to query GraphQL anyway does not need this: `me` on the
 * API answers from the token's own claims, in the same round trip. Use it for
 * gates that must decide before rendering.
 */
export interface ServerUser {
  id: string;
  email: string;
  displayName?: string;
  avatarUrl?: string;
}

/**
 * The current viewer, or `null` when this request is anonymous.
 *
 * A cookie being present proves nothing — this resolves the session against the
 * actors app, which is the only thing that can say whether it is still valid.
 */
export async function getOptionalServerUser(): Promise<ServerUser | null> {
  const session = await getServerSession();
  if (session === null) return null;
  return {
    id: session.user.id,
    email: session.user.email,
    displayName: session.user.name ?? undefined,
    avatarUrl: session.user.image ?? undefined,
  };
}

/**
 * As {@link getOptionalServerUser}, but redirects to `/sign-in` instead of
 * returning null — carrying the page asked for as `returnTo`, which the proxy
 * stamped on the request (`lib/auth/request-path.ts`; D19, X17).
 */
export async function getServerUser(): Promise<ServerUser> {
  const user = await getOptionalServerUser();

  if (!user) {
    const asked = (await headers()).get(REQUEST_PATH_HEADER);
    redirect(withReturnTo("/sign-in", asked));
  }

  return user;
}

/**
 * The signed-in viewer's id, redirecting to `/sign-in` like
 * {@link getServerUser} when the request is anonymous.
 *
 * perf-1202 contract C3: a page that only needs the id (or the signed-in
 * gate) calls this instead of {@link getServerUser}. It reads the `sub` of
 * the request's API JWT — normally the `cellar.api_token` cookie the proxy
 * set, so no round trip at all — verified against the actors app's key set.
 * Anything short of a verified token (no token, a forged or expired one, the
 * key set unreachable) falls back to {@link getServerUser}, which asks the
 * actors app and redirects a dead session to sign-in.
 *
 * A revoked session is therefore still honoured for at most the token
 * cookie's minute (ruling L6) — the same bound `services/api` applies to the
 * token itself.
 */
export async function getViewerId(): Promise<string> {
  const token = await getApiToken().catch(() => null);
  if (token !== null) {
    const id = await verifiedViewerId(token);
    if (id !== null) return id;
  }
  return (await getServerUser()).id;
}
