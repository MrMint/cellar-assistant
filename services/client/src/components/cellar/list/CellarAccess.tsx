"use client";

import { cn } from "@/lib/utils";
import { PRIVACY_OPTIONS } from "../CellarForm";

export type CellarAccessProps = {
  /** Null on somebody else's cellar: who else can look is not yours to read. */
  privacy: (typeof PRIVACY_OPTIONS)[number]["value"] | null;
  /** The place's name, when the server gives the viewer one. */
  place: string | null;
};

/**
 * CELLAR-21: who can look and where the cellar is, "Your friends can look ·
 * Hollow Oak Brewing", in the cellar form's own words.
 */
export const accessLine = ({
  privacy,
  place,
}: CellarAccessProps): string | null =>
  [PRIVACY_OPTIONS.find((o) => o.value === privacy)?.note, place]
    .filter(Boolean)
    .join(" · ") || null;

export function CellarAccess({
  className,
  ...access
}: CellarAccessProps & { className?: string }) {
  const line = accessLine(access);
  if (line === null) return null;
  return (
    <p data-slot="cellar-access" className={cn("t-cap m-0", className)}>
      {line}
    </p>
  );
}
