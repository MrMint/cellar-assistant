"use client";

import Image from "next/image";
import { Close } from "@/components/app/icons";
import { useOverlayLayer } from "@/components/app/overlays/layers";
import { useReturnFocus } from "@/components/app/useReturnFocus";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";

/** A photo, whole, over the full screen. Close, Esc, Back or a tap. */
export function PhotoViewer({
  url,
  label,
  open,
  onOpenChange,
}: {
  url: string;
  /** What the photo shows: its alt text. */
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  useOverlayLayer(open, () => onOpenChange(false));
  const returnFocus = useReturnFocus(open);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-slot="photo-viewer"
        aria-describedby={undefined}
        showCloseButton={false}
        onCloseAutoFocus={returnFocus}
        onClick={() => onOpenChange(false)}
        className="top-0 left-0 block md:left-0 h-dvh w-screen max-w-none translate-x-0 translate-y-0 rounded-none border-0 bg-background p-0 sm:max-w-none"
      >
        <DialogTitle className="sr-only">Photo</DialogTitle>
        <Image
          src={url}
          alt={label}
          width={1200}
          height={1200}
          className="absolute inset-0 size-full object-contain"
        />
        <DialogClose
          aria-label="Close"
          className="absolute top-[calc(env(safe-area-inset-top)+8px)] right-3 flex size-11 items-center justify-center rounded-disc border border-edge-2 bg-card text-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <Close aria-hidden className="size-5" />
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
