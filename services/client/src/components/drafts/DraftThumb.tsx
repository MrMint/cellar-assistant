"use client";

import Image from "next/image";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A draft's photo, or its kind glyph flat on the raised well (the kit's
 * no-photo plate under 75 px). The URL arrives with the draft (F-71).
 */
export function DraftThumb({
  imageUrl,
  glyph,
  className,
  sizes = "72px",
  blurred = false,
}: {
  /** The presigned URL, or null for none. */
  imageUrl?: string | null;
  glyph: ReactNode;
  className?: string;
  /** The rendered width for `next/image`: the largest thumb is 72 px. */
  sizes?: string;
  /** A photo the read could not use: blurred, so it reads as failed (RA-15). */
  blurred?: boolean;
}) {
  const url = imageUrl ?? null;
  return (
    <div
      data-slot="draft-thumb"
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden bg-raised",
        className,
      )}
    >
      {url !== null ? (
        // One stable presigned URL per object per window, so it can go
        // through the optimiser (`imagesConfig` in next.config.mjs).
        <Image
          src={url}
          alt=""
          fill
          sizes={sizes}
          className={cn("object-cover", blurred && "scale-110 blur-xs")}
        />
      ) : (
        glyph
      )}
    </div>
  );
}
