"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation } from "urql";
import { notify } from "@/components/app/notify";
import { PersonRow } from "@/components/app/parts/PersonRow";
import { UserAvatar } from "@/components/app/UserAvatar";
import { AcceptFriendRequestMutation } from "@/components/friend/fragments";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { failureFromTransport, unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import type { HubRequest } from "./me-hub-data";

/**
 * The hub's header (Shell-Home Me): the viewer's picture, name and email.
 * Plain: Edit profile and Settings are rows under Account.
 */
export function MeHeader({
  name,
  email,
  avatarUrl,
}: {
  name: string;
  email: string;
  avatarUrl: string | null;
}) {
  return (
    <header className="flex min-w-0 items-center gap-4 pt-2">
      {/* Decorative: the name is the heading beside it. */}
      <UserAvatar
        aria-hidden
        avatarUrl={avatarUrl}
        displayName={name}
        size="xl"
      />
      <div className="flex min-w-0 flex-col">
        <h1 className="t-title m-0 truncate text-ink">{name}</h1>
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
      name={request.displayName}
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
