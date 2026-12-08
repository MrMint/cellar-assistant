"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useNavigate } from "@/components/app/useNavigate";
import {
  NewCellarSheet,
  useCloseToParent,
} from "@/components/cellar/CellarForm";

/**
 * `/cellars/add` (CEL-12, MC-sheets): New cellar as the sheet, open over the
 * page. Closing it (Cancel, drag down, Escape) goes back where you were, or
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
        setOpen(false);
        navigate.replace(`/cellars/${id}/items`);
        router.refresh();
      }}
    />
  );
}
