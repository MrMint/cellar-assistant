"use client";

/**
 * `/tier-lists/[id]/edit`'s form: List details as a page, for a link or a
 * cold open (the list page opens the same form as a sheet). Save and Cancel
 * both go back to the list.
 */

import { useCallback } from "react";
import { useNavigate } from "@/components/app/useNavigate";
import { leaveSaved, leaveTo } from "@/components/make/leave";
import type { ResultOf } from "@/lib/api/graphql";
import type { TierListEditFragment } from "./fragments";
import { ListDetailsForm } from "./lists/ListSheets";

interface EditTierListClientProps {
  tierList: ResultOf<typeof TierListEditFragment>;
}

export function EditTierListClient({ tierList }: EditTierListClientProps) {
  const navigate = useNavigate();
  // Back, not on to the list again: its Back would reopen this form (R-526).
  const leave = useCallback(
    () => leaveTo(navigate, `/tier-lists/${tierList.id}`),
    [navigate, tierList.id],
  );
  const saved = useCallback(
    () => leaveSaved(navigate, `/tier-lists/${tierList.id}`),
    [navigate, tierList.id],
  );

  return (
    <ListDetailsForm tierList={tierList} onSubmitted={saved} onCancel={leave} />
  );
}
