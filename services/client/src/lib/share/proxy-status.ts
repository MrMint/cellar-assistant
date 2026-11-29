/**
 * Real 404s for the public pages, decided in the proxy (D24, X17).
 *
 * With Cache Components every page sends its prerendered shell first, and the
 * shell's first byte fixes the status at 200: a `notFound()` inside the page
 * runs after that, even on a route with an empty shell and `instant = false`
 * (bundled docs: 03-file-conventions/loading.md, "Status codes"). The share
 * pages and invite links are the ones whose status is a contract (a private
 * and a missing link answer the same 404, to people and to link-preview
 * crawlers alike), so the proxy asks the API first, on a page load only, and
 * on a definite NOT_FOUND rewrites to a page that calls `notFound()` while it
 * prerenders, which is the one way a 404 survives the shell
 * (`app/share/unavailable`, `app/invite/unavailable`,
 * `app/(authenticated)/add/unavailable`). The pages still answer the same way
 * when they render, so a client navigation, which carries no status, shows
 * the same not-found page.
 *
 * Fails open: an API that errors, or does not answer within `CHECK_MS`, lets
 * the request through to render as before (the page then shows its own
 * not-found UI, with a 200). The read is the anonymous one the page makes,
 * so it can only ever say what the page would say to everyone.
 */
import { ActorErrorFieldsFragment } from "../api/errors.ts";
import { graphql } from "../api/graphql.ts";
import { anonymousApiQuery } from "../api/urql-anonymous.ts";
import { type ShareTarget, shareTargetOf } from "./routes.ts";

/** Where a definite miss is rewritten; each prerenders as a 404. */
export const UNAVAILABLE = {
  share: "/share/unavailable",
  invite: "/invite/unavailable",
  addItem: "/add/unavailable",
} as const;

/** How long the proxy waits for the API before letting the request through. */
export const CHECK_MS = 1500;

/**
 * A browser's (or a crawler's) page load, not a client navigation or a
 * prefetch: only a document response carries a status anyone reads.
 */
export const isDocumentRequest = (headers: Headers, method: string): boolean =>
  method === "GET" &&
  headers.get("rsc") === null &&
  headers.get("next-router-prefetch") === null &&
  (headers.get("accept") ?? "").includes("text/html");

export const ShareTierListExists = graphql(
  `
  query ShareTierListExists($id: ID!) {
    sharedTierList(id: $id) {
      __typename
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

export const ShareRecipeExists = graphql(
  `
  query ShareRecipeExists($id: ID!) {
    sharedRecipe(id: $id) {
      __typename
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

export const ShareItemExists = graphql(
  `
  query ShareItemExists($id: ID!, $type: ItemType!) {
    sharedItem(id: $id, type: $type) {
      __typename
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

export const InviteExists = graphql(
  `
  query InviteExists($token: String!) {
    friendInvitePreview(token: $token) {
      __typename
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

type Answer = { __typename: string; code?: string | null } | null | undefined;

/** `true` found, `false` a definite NOT_FOUND, `null` anything else. */
export const verdict = (answer: Answer, success: string): boolean | null => {
  if (answer === null || answer === undefined) return null;
  if (answer.__typename === success) return true;
  return answer.code === "NOT_FOUND" ? false : null;
};

const withinBudget = async <T>(read: Promise<T>): Promise<T | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), CHECK_MS);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

/** Does the public page for `target` exist, for everyone? */
export async function shareExists(
  target: ShareTarget,
): Promise<boolean | null> {
  switch (target.kind) {
    case "tier-list": {
      const data = await withinBudget(
        anonymousApiQuery(ShareTierListExists, { id: target.id }),
      );
      return verdict(data?.sharedTierList, "SharedTierList");
    }
    case "recipe": {
      const data = await withinBudget(
        anonymousApiQuery(ShareRecipeExists, { id: target.id }),
      );
      return verdict(data?.sharedRecipe, "SharedRecipe");
    }
    case "item": {
      const data = await withinBudget(
        anonymousApiQuery(ShareItemExists, {
          id: target.id,
          type: target.type,
        }),
      );
      return verdict(data?.sharedItem, "SharedItem");
    }
  }
}

/** Does the invite behind `token` still exist? */
export async function inviteExists(token: string): Promise<boolean | null> {
  const data = await withinBudget(anonymousApiQuery(InviteExists, { token }));
  return verdict(data?.friendInvitePreview, "FriendInvitePreview");
}

/** The share target a `/share/…` path serves, if it names one. */
export const shareTargetOfPublicPath = (
  pathname: string,
): ShareTarget | null => {
  const match =
    /^\/share(\/tier-lists\/[^/]+|\/recipes\/[^/]+)\/?$/.exec(pathname) ??
    /^\/share\/items(\/[a-z]+\/[^/]+)\/?$/.exec(pathname);
  return match?.[1] ? shareTargetOf(match[1]) : null;
};

/** The token of an `/invite/<token>` path (not the not-found page's own). */
export const inviteTokenOf = (pathname: string): string | null => {
  const match = /^\/invite\/([^/]+)\/?$/.exec(pathname);
  if (!match?.[1] || `/invite/${match[1]}` === UNAVAILABLE.invite) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
};
