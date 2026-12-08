"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import {
  type CellarEditData,
  EditCellarBody,
  useCloseToParent,
} from "@/components/cellar/CellarForm";

type Profile = { id: string; displayName: string; avatarUrl?: string | null };

interface EditCellarClientProps {
  cellar: CellarEditData;
  viewer: Profile | null;
}

/**
 * `/cellars/[id]/edit` (CEL-15, MC-sheets): Edit cellar as the sheet, open
 * over the page, from the server page's read (which also gates on
 * ownership). Save, Cancel or a dismiss go back to the shelf (or where you
 * came from); Save refreshes it first.
 */
export const EditCellarClient = ({ cellar, viewer }: EditCellarClientProps) => {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const close = useCloseToParent(`/cellars/${cellar.id}/items`);
  const dismiss = () => {
    setOpen(false);
    close();
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) dismiss();
      }}
      title="Edit cellar"
      hideTitle
    >
      <div data-slot="edit-cellar-sheet">
        <EditCellarBody
          cellar={cellar}
          viewerId={viewer?.id ?? null}
          viewer={viewer}
          onSaved={() => {
            router.refresh();
            dismiss();
          }}
          onCancel={dismiss}
        />
      </div>
    </ResponsiveDialog>
  );
};
