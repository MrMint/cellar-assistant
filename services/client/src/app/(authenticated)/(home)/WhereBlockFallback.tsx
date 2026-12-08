import { ShellBlocks } from "@/components/app/LoadingShell";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * "You're at" while the cellars stream in, and in Home's loading shell
 * (Landing `loading`, STATES-12): the eyebrow drawn, the name a bar.
 */
export function WhereBlockFallback() {
  return (
    <div data-slot="home-where" className="flex flex-col gap-1">
      <p className="t-micro m-0 text-ink-2">You're at</p>
      <ShellBlocks>
        <Skeleton className="h-8 w-56" />
      </ShellBlocks>
    </div>
  );
}
