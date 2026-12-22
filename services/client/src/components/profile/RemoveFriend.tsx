"use client";

import { UserMinus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { flushSync } from "react-dom";
import { useMutation, useQuery } from "urql";
import { ConfirmSheet } from "@/components/app/ConfirmSheet";
import { ICON_STROKE } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { afterHistorySettles } from "@/components/app/overlays/layers";
import { useNavigate } from "@/components/app/useNavigate";
import { RemoveFriendMutation } from "@/components/friend/fragments";
import { Button } from "@/components/ui/button";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";

/** The viewer's own cellars and who else owns each: never anyone else's. */
const OwnedCellarsQuery = graphql(
  `
  query RemoveFriendCellars {
    myCellars(first: 100, section: MINE) {
      __typename
      ... on CellarConnection {
        pageInfo {
          hasNextPage
        }
        edges {
          node {
            id
            name
            createdById
            coOwnerIds
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * What goes with a friend, and what does not: a cellar you both own stays
 * shared, whoever made it. `kept` is null while that is not known.
 */
export const removeFriendWords = (
  name: string,
  kept: readonly string[] | null,
): string => {
  const goes =
    "You stop seeing each other’s check-ins, and friends-only cellars, lists and recipes";
  if (kept === null)
    return `${goes}. A cellar you both own stays shared until you change that in Edit cellar.`;
  if (kept.length === 0) return `${goes}.`;
  const cellars = new Intl.ListFormat("en-US").format(kept);
  return `${goes}. You and ${name} still own ${cellars} together. To change that, open Edit cellar there.`;
};

/**
 * "Remove friend", at the foot of their profile (Social-Friends 05, 07; lead's
 * ruling 2): it asks first, because being friends again takes a new request
 * the other person must accept, so Undo could not bring it back (KIT § 4).
 * Only the confirm's button writes, and only for the person this profile is
 * of. Then back to Friends with "You and Maya Chen are no longer friends"
 * (15) — or, in the desktop pane, whatever `onRemoved` does.
 */
export function RemoveFriend({
  userId,
  name,
  onRemoved,
}: {
  userId: string;
  name: string;
  onRemoved?: () => void;
}) {
  const navigate = useNavigate();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, removeFriend] = useMutation(RemoveFriendMutation);

  const [owned] = useQuery({
    query: OwnedCellarsQuery,
    requestPolicy: "cache-and-network",
  });
  const cellars = unwrapResult(owned.data?.myCellars, "CellarConnection");
  const kept =
    cellars.ok && !cellars.data.pageInfo.hasNextPage
      ? cellars.data.edges
          .filter(
            ({ node }) =>
              node.createdById === userId || node.coOwnerIds.includes(userId),
          )
          .map(({ node }) => node.name)
      : null;

  const onConfirm = async () => {
    const result = await removeFriend({ userId });
    const payload = result.data?.removeFriend;
    // Now, not on React's next turn: the sheet's Back must be under way
    // before `afterHistorySettles` looks for it.
    flushSync(() => setOpen(false));
    if (payload?.__typename !== "RemoveFriendPayload") {
      notify(`Couldn't remove ${name}`, { tone: "error" });
      return;
    }
    notify(`You and ${name} are no longer friends`);
    if (onRemoved !== undefined) {
      onRemoved();
      return;
    }
    // The closing sheet takes its own history entry back first; a push before
    // that is undone by it, and lands back on this profile (PEOPLE-2).
    afterHistorySettles(() => {
      navigate.push("/friends");
      router.refresh();
    });
  };

  return (
    <div className="border-hair border-t pt-2">
      <Button
        variant="ghost"
        className="px-1 text-danger hover:text-danger"
        onClick={() => setOpen(true)}
      >
        <UserMinus aria-hidden strokeWidth={ICON_STROKE} />
        Remove friend
      </Button>
      <ConfirmSheet
        open={open}
        onOpenChange={setOpen}
        title={`Remove ${name}?`}
        description={removeFriendWords(name, kept)}
        cancelLabel="Keep friend"
        confirmLabel="Remove"
        pending={state.fetching}
        onConfirm={() => void onConfirm()}
      />
    </div>
  );
}
