"use client";

/**
 * The browser's client for better-auth, speaking to `/api/auth/*` on this
 * origin (proxied to `services/actors` — see `auth-proxy.ts`).
 *
 * ## Why this is hand-written rather than `better-auth/react`
 *
 * `better-auth` is a dependency of `services/actors`, not of this app. There is
 * one lockfile at the workspace root now (`sharedWorkspaceLockfile: true`), so
 * adding it here rewrites that shared lockfile and touches every project's
 * resolution — a bigger blast radius than this file's surface is worth. The surface below is deliberately shaped like
 * `createAuthClient()`'s (`{ data, error }` results, `signIn.email`,
 * `signIn.social`, `signUp.email`, `signOut`, `useSession`) so that swapping
 * in the real client later is a change to this file and nothing else.
 *
 * Every call is same-origin, so the session cookie rides along without any
 * `credentials` juggling, and `next.config.mjs`'s `connect-src 'self'` is
 * satisfied.
 */

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { HOME_PATH, withReturnTo } from "../../utilities/sanitize-return-to.ts";
import type {
  AuthErrorBody,
  AuthSession,
  AuthUser,
  SocialProvider,
} from "./endpoints.ts";
import { AUTH_BASE_PATH, authEndpoint } from "./endpoints.ts";

export type AuthResult<T> =
  { data: T; error: null } | { data: null; error: AuthErrorBody };

/** better-auth's codes for an email that already has an account. */
export const isEmailTaken = (code: string | undefined): boolean =>
  code === "USER_ALREADY_EXISTS" ||
  code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL";

/** The refusals a person can act on, by better-auth's code. */
const REFUSALS: Readonly<Record<string, string>> = {
  INVALID_EMAIL_OR_PASSWORD: "That email and password don't match",
  INVALID_EMAIL: "Enter a full email address, like name@example.com",
  PASSWORD_TOO_SHORT: "Use a longer password",
  PASSWORD_TOO_LONG: "Use a shorter password",
};

/**
 * The words for a refused call (L9): never the server's own message or its
 * status, always what to do next. `code` stays, for a form that needs to know
 * which field it is about.
 */
const refusal = (status: number, body: unknown): AuthErrorBody => {
  const code =
    typeof body === "object" &&
    body !== null &&
    "code" in body &&
    typeof body.code === "string"
      ? body.code
      : undefined;
  const message = isEmailTaken(code)
    ? "You already have an account"
    : ((code === undefined ? undefined : REFUSALS[code]) ??
      (status === 429
        ? "Too many tries. Wait a minute, then try again."
        : status >= 500
          ? "Cellar Assistant isn't answering. Try again in a minute."
          : "That didn't work. Check what you typed and try again."));
  return code === undefined ? { message } : { message, code };
};

const call = async <T>(
  path: string,
  init: RequestInit = {},
): Promise<AuthResult<T>> => {
  let response: Response;
  try {
    response = await fetch(`${AUTH_BASE_PATH}${path}`, {
      // Same origin, but stated: a stale cached sign-in response would be a
      // security bug, not a rendering glitch.
      cache: "no-store",
      ...init,
      headers: { accept: "application/json", ...init.headers },
    });
  } catch {
    return {
      data: null,
      error: {
        message: navigator.onLine
          ? "Couldn't reach Cellar Assistant. Check your connection and try again."
          : "You're offline. Try again when you're connected.",
        code: "NETWORK_ERROR",
      },
    };
  }

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    return { data: null, error: refusal(response.status, body) };
  }

  return { data: body as T, error: null };
};

const post = <T>(path: string, payload: unknown): Promise<AuthResult<T>> =>
  call<T>(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });

/**
 * better-auth resolves a relative `callbackURL` against its own `baseURL`,
 * which is `services/actors` — so a relative path would land the browser on the
 * actor host after an OAuth round trip. Absolute URLs on this origin are
 * accepted because the origin is in `AUTH_TRUSTED_ORIGINS`.
 */
const absolute = (path: string): string =>
  new URL(path, window.location.origin).toString();

export type SignInEmailInput = {
  email: string;
  password: string;
  rememberMe?: boolean;
};

export type SignUpEmailInput = {
  email: string;
  password: string;
  name?: string;
};

type SessionResponse = { token: string; user: AuthUser };

export const authClient = {
  signIn: {
    email: (input: SignInEmailInput) =>
      post<SessionResponse>(authEndpoint.signInEmail, input),

    /**
     * Returns `{ url }` for the identity provider; the caller navigates. The
     * provider then redirects to `<BETTER_AUTH_URL>/api/auth/callback/<id>`,
     * which is registered with the provider and configured in `infra/.env`.
     */
    social: (provider: SocialProvider, callbackPath = HOME_PATH) =>
      post<{ url: string; redirect: boolean }>(authEndpoint.signInSocial, {
        provider,
        // One URL for both a returning and a brand-new account
        // (better-auth's `newUserCallbackURL` falls back to it), so the
        // destination survives a social *sign-up* as well (D19).
        callbackURL: absolute(callbackPath),
        // A provider error lands back on sign-in with the destination still
        // attached, rather than dropping it.
        errorCallbackURL: absolute(withReturnTo("/sign-in", callbackPath)),
      }),
  },

  signUp: {
    /**
     * `name` is required by better-auth's body schema, so an absent one is
     * sent as `""` — **never** the email. A display name is shown to every
     * signed-in user and matched by `userSearch`, and defaulting it to the
     * address published every address whose owner left the field blank (W4
     * security F2). The actor host turns `""` into a neutral handle
     * (`services/actors/src/auth/display-name.ts`).
     */
    email: (input: SignUpEmailInput) =>
      post<SessionResponse>(authEndpoint.signUpEmail, {
        ...input,
        name: input.name ?? "",
      }),
  },

  signOut: () => post<{ success: boolean }>(authEndpoint.signOut, {}),

  /** `null` — with a 200 — when there is no session. */
  getSession: () => call<AuthSession | null>(authEndpoint.getSession),

  /**
   * Present for completeness and for debugging. Application code should not
   * need it: the browser sends a cookie to `/api/graphql` and the proxy
   * does the exchange, so no JWT is ever held in client memory.
   */
  getToken: () => call<{ token: string }>(authEndpoint.token),
};

/** Redirects the browser into an OAuth flow, or returns the error. */
export const startSocialSignIn = async (
  provider: SocialProvider,
  callbackPath?: string,
): Promise<AuthErrorBody | null> => {
  const { data, error } = await authClient.signIn.social(
    provider,
    callbackPath,
  );
  if (error !== null) return error;
  window.location.href = data.url;
  return null;
};

// ---------------------------------------------------------------------------
// Session store
// ---------------------------------------------------------------------------

/**
 * One shared session snapshot for the whole tree, refreshed on mount and
 * whenever the tab regains focus.
 *
 * There is no subscription transport in the new stack — the design review
 * removed GraphQL subscriptions and replaced them with polling — so this
 * revalidates on events rather than holding a socket open.
 */
type SessionState = {
  session: AuthSession | null;
  status: "pending" | "ready";
};

let state: SessionState = { session: null, status: "pending" };
const listeners = new Set<() => void>();
let inFlight: Promise<void> | null = null;

const emit = (next: SessionState): void => {
  state = next;
  listeners.forEach((listener) => {
    listener();
  });
};

const revalidate = (): Promise<void> => {
  inFlight ??= authClient.getSession().then(({ data, error }) => {
    emit({ session: error === null ? data : null, status: "ready" });
    inFlight = null;
  });
  return inFlight;
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const getSnapshot = (): SessionState => state;
// The server has no browser session to report; server components use
// `auth-server.ts` instead of this hook.
const getServerSnapshot = (): SessionState => ({
  session: null,
  status: "pending",
});

export type UseSession = SessionState & {
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
};

export const useSession = (): UseSession => {
  const snapshot = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  useEffect(() => {
    if (state.status === "pending") void revalidate();
    const onFocus = (): void => {
      void revalidate();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  const signOut = useCallback(async (): Promise<void> => {
    await authClient.signOut();
    emit({ session: null, status: "ready" });
  }, []);

  return { ...snapshot, refresh: revalidate, signOut };
};

/**
 * `useState`-shaped helper for the sign-in and sign-up forms: one pending flag
 * and one error, so a form does not have to reimplement it.
 *
 * `onSuccess` runs after the session is re-read and **in the same tick as
 * `pending` goes false**, so a form that starts its navigation there (in a
 * transition — `useLanding`) hands its spinner straight to the navigation's
 * with no frame between them where the button looks idle (X01: "the submit
 * spinner persists until navigation commits"). The session re-read used to
 * run after `pending` had already gone false, which was exactly that frame.
 */
export const useAuthAction = <TInput>(
  action: (input: TInput) => Promise<AuthResult<unknown>>,
): {
  run: (input: TInput, onSuccess?: () => void) => Promise<boolean>;
  pending: boolean;
  error: AuthErrorBody | null;
} => {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<AuthErrorBody | null>(null);

  const run = useCallback(
    async (input: TInput, onSuccess?: () => void): Promise<boolean> => {
      setPending(true);
      setError(null);
      const result = await action(input);
      if (result.error !== null) {
        setPending(false);
        setError(result.error);
        return false;
      }
      await revalidate();
      onSuccess?.();
      setPending(false);
      return true;
    },
    [action],
  );

  return { run, pending, error };
};
