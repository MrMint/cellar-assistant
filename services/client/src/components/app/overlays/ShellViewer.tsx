"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { useQuery } from "urql";
import {
  FRIEND_REQUESTS_PAGE,
  MeHubQuery,
  meHubFromResult,
  PINNED_TIER_LISTS,
} from "@/components/user/me-hub-data";
import type { ResultOf } from "@/lib/api/graphql";

/** Who is signed in, as the tab bar's Me avatar draws them. */
export type ShellViewer = {
  displayName?: string | null;
  avatarUrl?: string | null;
  /** Incoming friend requests still pending: the Me badge (KIT amendments). */
  requests?: number;
};

/** Exported for tests and the kit gallery, which draw the shell without the API. */
export const ShellViewerContext = createContext<ShellViewer>({});

/**
 * What the shell learns after it has rendered, held outside React context:
 * the friend-request count, and the viewer's name and picture. The provider
 * sits above every page, and both answer after mount, often while React is
 * still hydrating the page's streamed `loading.tsx` boundary. A context
 * change then makes React client-render that boundary instead of hydrating
 * it, which leaves the server's copy in a hidden `S:n` div beside the
 * client's: two of everything on the page for a few hundred ms (m10-make, the
 * F-24 rows). A store changes only the components that read it.
 *
 * The name and picture arrive this way because the shell is part of every
 * route's static shell (Cache Components): the layout renders the tab bar
 * before it knows who is signed in, and `ShellViewerFeed`, streamed in
 * behind its own Suspense boundary, hands the viewer over when the session
 * resolves. Until then the Me avatar is the neutral one, at the same size.
 */
type Store<T> = {
  get: () => T | undefined;
  set: (value: T) => void;
  subscribe: (onChange: () => void) => () => void;
};

const makeStore = <T,>(same: (a: T, b: T) => boolean): Store<T> => {
  let value: T | undefined;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      if (value !== undefined && same(value, next)) return;
      value = next;
      listeners.forEach((onChange) => {
        onChange();
      });
    },
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
      };
    },
  };
};

type Identity = Pick<ShellViewer, "displayName" | "avatarUrl">;

type ShellStores = {
  requests: Store<number>;
  identity: Store<Identity>;
};

const makeStores = (): ShellStores => ({
  requests: makeStore<number>((a, b) => a === b),
  identity: makeStore<Identity>(
    (a, b) => a.displayName === b.displayName && a.avatarUrl === b.avatarUrl,
  ),
});

const ShellStoresContext = createContext<ShellStores | null>(null);
const noSubscribe = () => () => {};
const nothing = (): undefined => undefined;

/**
 * The viewer the shell draws; empty outside `ShellViewerProvider`. Under the
 * provider, `requests` comes from its store, and the name and picture from
 * `ShellViewerFeed` once it has spoken (the provider's props until then);
 * without one (tests, the kit gallery) it is whatever `ShellViewerContext`
 * was given.
 */
export const useShellViewer = (): ShellViewer => {
  const viewer = useContext(ShellViewerContext);
  const stores = useContext(ShellStoresContext);
  const requests = useSyncExternalStore(
    stores?.requests.subscribe ?? noSubscribe,
    stores?.requests.get ?? nothing,
    nothing,
  );
  const identity = useSyncExternalStore(
    stores?.identity.subscribe ?? noSubscribe,
    stores?.identity.get ?? nothing,
    nothing,
  );
  if (stores === null) return viewer;
  return identity === undefined
    ? { ...viewer, requests }
    : {
        ...viewer,
        displayName: identity.displayName,
        avatarUrl: identity.avatarUrl,
        requests,
      };
};

/** The API caps `first` at 100; past that the badge reads "99+". */
const REQUESTS_PAGE = FRIEND_REQUESTS_PAGE;

/**
 * The pending requests in the Me hub's result (the same document the Me
 * page reads, so the two share one cache entry); a failed read is 0.
 */
export const pendingRequests = (
  data: ResultOf<typeof MeHubQuery> | null | undefined,
): number => meHubFromResult(data).pendingFriendRequests;

/** The most the avatar's badge spells out; past it the badge reads "9+" (kit-rules me-avatar). */
const BADGE_MAX = 9;

/** The badge's words: the count, "9+" past nine (kit-rules me-avatar). */
export const badgeCount = (count: number): string =>
  count > BADGE_MAX ? `${BADGE_MAX}+` : `${count}`;

/** "Me", or "Me, 2 friend requests" when some wait (KIT amendments). */
export const meLabel = (requests: number | undefined): string =>
  requests === undefined || requests <= 0
    ? "Me"
    : `Me, ${badgeCount(requests)} friend request${requests === 1 ? "" : "s"}`;

/**
 * Provides the viewer to the tab bar and rail, and reads the friend requests
 * waiting on them for the Me badge. Mount inside the GraphQL provider. A
 * failed read draws no badge, never an error. The context value stays the
 * same object when the read answers, or the feed speaks (see `Store`).
 */
export function ShellViewerProvider({
  displayName,
  avatarUrl,
  children,
}: {
  displayName?: string | null;
  avatarUrl?: string | null;
  children: ReactNode;
}) {
  const [stores] = useState(makeStores);
  const viewer = useMemo(
    () => ({ displayName, avatarUrl }),
    [displayName, avatarUrl],
  );
  const [{ data }] = useQuery({
    query: MeHubQuery,
    variables: { pinned: PINNED_TIER_LISTS, requests: REQUESTS_PAGE },
    requestPolicy: "cache-and-network",
  });
  const requests = pendingRequests(data);
  useEffect(() => stores.requests.set(requests), [stores, requests]);
  return (
    <ShellViewerContext.Provider value={viewer}>
      <ShellStoresContext.Provider value={stores}>
        {children}
      </ShellStoresContext.Provider>
    </ShellViewerContext.Provider>
  );
}

/**
 * Hands the signed-in viewer's name and picture to the shell's Me avatar. The
 * `(authenticated)` layout renders it inside its own Suspense boundary, once
 * the session resolves, so the tab bar itself never waits for the session.
 * It renders nothing; the store update changes only what reads the viewer.
 */
export function ShellViewerFeed({
  displayName,
  avatarUrl,
}: {
  displayName?: string | null;
  avatarUrl?: string | null;
}) {
  const stores = useContext(ShellStoresContext);
  useEffect(() => {
    stores?.identity.set({ displayName, avatarUrl });
  }, [stores, displayName, avatarUrl]);
  return null;
}
