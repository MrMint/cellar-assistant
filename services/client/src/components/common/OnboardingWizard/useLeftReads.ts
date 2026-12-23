"use client";

import { useMemo } from "react";
import { DiscardNeedsDetailsDraftMutation } from "@/components/drafts/queries";
import type { LeftReads } from "./keep-left-read";
import { KeepReadMutation, SaveDraftMutation } from "./queries";
import { useDraftWrite } from "./useDraftWrite";

/** LB36: the writes a read is kept with, or taken back by, once it is left. */
export function useLeftReads(): LeftReads {
  const save = useDraftWrite(SaveDraftMutation);
  const keep = useDraftWrite(KeepReadMutation);
  const drop = useDraftWrite(DiscardNeedsDetailsDraftMutation);
  return useMemo(() => ({ save, keep, drop }), [save, keep, drop]);
}
