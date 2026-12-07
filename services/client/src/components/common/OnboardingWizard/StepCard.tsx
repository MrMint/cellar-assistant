import type { ComponentProps } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * The wizard's two-up step layout: the capture surface beside its side card,
 * stacked on phones and side by side from `md` (Joy's `Grid xs=12 md=6`).
 */
export const StepGrid = ({ className, ...props }: ComponentProps<"div">) => (
  <div
    className={cn("grid grid-cols-1 gap-4 md:grid-cols-2", className)}
    {...props}
  />
);

/** A tonal step surface: `ui/card` without the border (design §3.3). */
export const StepCard = ({ className, ...props }: ComponentProps<"div">) => (
  <Card
    className={cn("gap-4 border-0 bg-card p-4 shadow-none", className)}
    {...props}
  />
);
