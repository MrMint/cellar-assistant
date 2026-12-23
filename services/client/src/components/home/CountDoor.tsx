import type { ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/lib/utils";
import { SeeAllChevron } from "./HomeLayout";
import { PressLink } from "./PressLink";

/**
 * "225 bottles ›" under the greeting (All-bottles `door-home`): 36 drawn, 44
 * to tap. `inline` is the desktop header's meta line, which clips what leaves
 * it, so the focus outline is drawn inside.
 */
export function CountDoor({
  href,
  inline,
  children,
}: {
  href: string;
  inline: boolean;
  children: ReactNode;
}) {
  return (
    <PressLink
      href={href}
      data-slot="home-count"
      className={cn(
        buttonVariants({ variant: "outline", size: "sm" }),
        "t-head tabular pr-2 text-ink",
        inline
          ? "focus-visible:-outline-offset-2"
          : "animate-in fade-in duration-(--ca-dur-medium) ease-enter",
      )}
    >
      {children}
      <SeeAllChevron />
    </PressLink>
  );
}
