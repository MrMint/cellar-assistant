"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation } from "urql";
import { PersonAdd } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { ListRow } from "@/components/app/Page";
import { PersonRow } from "@/components/app/parts/PersonRow";
import { UserAvatar } from "@/components/app/UserAvatar";
import { AcceptFriendRequestMutation } from "@/components/friend/fragments";
import { InviteSheet } from "@/components/share/InviteFriendsCard";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { failureFromTransport, unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { Well } from "./MeRow";
import type { HubRequest } from "./me-hub-data";
import { PressLink } from "./PressLink";

/**
 * The hub's header (Shell-Home Me): the viewer's picture, name and email.
 * Plain: Edit profile and Settings are rows under Account.
 */
/** The id of Me's header, which the compact bar (`MeBack`) watches. */
export const ME_HEAD_ID = "me-head";

export function MeHeader({
  name,
  email,
  avatarUrl,
}: {
  name: string;
  email: string;
  avatarUrl: string | null;
}) {
  // From `md` the desktop header holds the page's h1 ("Me", MeBack), so the
  // name is plain text there (Home-desktop `me`: `p.h-xl`); on a phone it is
  // the heading. The server draws the phone's.
  const desktop = useMediaQuery(breakpointUp("md"));
  const Name = desktop ? "p" : "h1";
  return (
    <header id={ME_HEAD_ID} className="flex min-w-0 items-center gap-4 pt-2">
      {/* Decorative: the name is the heading beside it. */}
      <UserAvatar
        aria-hidden
        avatarUrl={avatarUrl}
        displayName={name}
        size="xl"
        // FI1-14: the board draws a filled disc with light initials.
        className="bg-sel font-light"
      />
      <div className="flex min-w-0 flex-col">
        <Name className="t-screen m-0 truncate text-ink lg:text-[34px] lg:leading-[38px] lg:tracking-[-0.022em]">
          {name}
        </Name>
        {name !== email && (
          <p className="t-cap m-0 truncate text-ink-2">{email}</p>
        )}
      </div>
    </header>
  );
}

/**
 * A friend request sent to the viewer, answered in place (Shell-Home Me,
 * Friends; L50 moved them here from Home): an outlined Accept that sends
 * only the request's id — the API answers it as the viewer, so there is no
 * one else's request to accept. While it is sent, the button holds a
 * spinner in place of its word (Shell-Home "Me, accepting").
 */
export function MeRequestRow({ request }: { request: HubRequest }) {
  const router = useRouter();
  const [, accept] = useMutation(AcceptFriendRequestMutation);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  if (done) return null;
  return (
    <PersonRow
      className="pr-2 pl-3.5"
      // F-225: the name opens their profile, as Friends' other rows do.
      name={
        <PressLink
          href={`/users/${request.userId}`}
          overlay
          underline="none"
          className="text-ink"
        >
          {request.displayName}
        </PressLink>
      }
      displayName={request.displayName}
      avatarUrl={request.avatarUrl}
      status="Wants to be friends"
      actions={
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          aria-busy={busy || undefined}
          aria-label={`Accept ${request.displayName}`}
          onClick={async () => {
            setBusy(true);
            const response = await accept({ requestId: request.id });
            const failure = response.error
              ? failureFromTransport(response.error)
              : (() => {
                  const result = unwrapResult(
                    response.data?.acceptFriendRequest,
                    "AcceptFriendRequestPayload",
                  );
                  return result.ok ? null : result.error;
                })();
            setBusy(false);
            if (failure !== null) {
              feedback("refuse");
              notify("That request couldn't be accepted", {
                description: "Try again from Friends.",
                tone: "error",
              });
              return;
            }
            feedback("success");
            setDone(true);
            notify(`${request.displayName} is your friend`);
            router.refresh();
          }}
        >
          {busy ? <Spinner aria-hidden className="text-ink-3" /> : "Accept"}
        </Button>
      }
    />
  );
}

/**
 * "Invite a friend" (Shell-Home Me): opens the invite sheet in place, so it
 * is a button with no chevron (RA-17 (1): a row that opens a sheet).
 */
export function MeInviteRow() {
  const [open, setOpen] = useState(false);
  // Mounted on the first tap: the sheet reads the invite link when it mounts.
  const [opened, setOpened] = useState(false);
  return (
    <>
      <ListRow
        leading={<Well icon={PersonAdd} />}
        title={
          <button
            type="button"
            data-slot="link"
            aria-haspopup="dialog"
            onClick={() => {
              setOpened(true);
              setOpen(true);
            }}
            className="w-full text-left text-ink outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-act-ink"
          >
            Invite a friend
          </button>
        }
      />
      {opened && <InviteSheet open={open} onOpenChange={setOpen} />}
    </>
  );
}
