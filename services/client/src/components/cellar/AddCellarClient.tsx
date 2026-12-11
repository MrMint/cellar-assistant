"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { afterHistorySettles } from "@/components/app/overlays/layers";
import { useNavigate } from "@/components/app/useNavigate";
import {
  NewCellarSheet,
  useCloseToParent,
} from "@/components/cellar/CellarForm";

/**
 * `/cellars/add` (CEL-12, MC-sheets, DSA-71): New cellar as the sheet (a 560
 * dialog from `md`), open over the Cellars index the route draws behind it
 * (Cellars-desktop `index-new`). Closing it (Cancel, drag down, Escape) goes back where you were, or
 * to the index on a cold load. Make cellar replaces this route with the new
 * cellar's shelf, so Back does not reopen an empty form.
 */
export function AddCellarClient() {
  const router = useRouter();
  const navigate = useNavigate();
  const [open, setOpen] = useState(true);
  const close = useCloseToParent("/cellars");
  return (
    <NewCellarSheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) close();
      }}
      onCreated={(id) => {
        // F-176: the sheet takes its history entry back off a tick after it
        // closes; a replace made before that lands on the sheet's entry and
        // is popped with it, leaving you on /cellars/add (as H5-125 was).
        setOpen(false);
        afterHistorySettles(() => {
          navigate.replace(`/cellars/${id}/items`);
          router.refresh();
        });
      }}
    />
  );
}
