"use client";

import { Link } from "@/components/app/Link";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/lib/utils";
import { isCodeName } from "./code-name";

/**
 * Someone who gave no name is "member-1a2b3c" to everyone (START-9): say so
 * where friends are found, with the way to change it. Nothing once named.
 */
export function AddYourName({
  displayName,
  className,
}: {
  displayName: string | null | undefined;
  className?: string;
}) {
  if (!isCodeName(displayName)) return null;
  return (
    <p
      data-slot="add-your-name"
      className={cn(
        "t-body m-0 flex flex-wrap items-center gap-x-2 text-ink-2",
        className,
      )}
    >
      Friends see you as {displayName}.
      <Link
        href="/users/edit"
        underline="none"
        className={buttonVariants({ variant: "outline" })}
      >
        Add your name
      </Link>
    </p>
  );
}
