"use client";

/**
 * `/tier-lists/[id]/edit`'s form: List details as a page, for a link or a
 * cold open (the list page opens the same form as a sheet). Save and Cancel
 * both go back to the list.
 */

import { useCallback, useRef } from "react";
import { useNavigate } from "@/components/app/useNavigate";
import { useLeaveOnce } from "@/components/make/leave";
import type { ResultOf } from "@/lib/api/graphql";
import type { TierListEditFragment } from "./fragments";
import { ListDetailsForm } from "./lists/ListSheets";

interface EditTierListClientProps {
  tierList: ResultOf<typeof TierListEditFragment>;
}

export function EditTierListClient({ tierList }: EditTierListClientProps) {
  const navigate = useNavigate();
  const { leave, begin } = useLeaveOnce(navigate);
  const listHref = `/tier-lists/${tierList.id}`;
  /** Taken as each save starts. */
  const leaveSaved = useRef<ReturnType<typeof begin> | null>(null);
  // Back, not on to the list again: its Back would reopen this form (R-526).
  const cancel = useCallback(() => leave(listHref), [leave, listHref]);
  const saved = useCallback(() => leaveSaved.current?.(listHref), [listHref]);

  return (
    <div
      className="contents"
      onSubmitCapture={() => {
        leaveSaved.current = begin();
      }}
    >
      <ListDetailsForm
        tierList={tierList}
        onSubmitted={saved}
        onCancel={cancel}
      />
    </div>
  );
}
