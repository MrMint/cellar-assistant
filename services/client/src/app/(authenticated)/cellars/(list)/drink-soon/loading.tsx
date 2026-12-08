import { LoadingShell, ShellBlocks } from "@/components/app/LoadingShell";
import { Skeleton } from "@/components/ui/skeleton";

const ROWS = ["w-[64%]", "w-[52%]", "w-[70%]", "w-[58%]", "w-[46%]"];

/** `/cellars/drink-soon` while it loads: its title, then rows as loaded. */
export default function DrinkSoonLoading() {
  return (
    <LoadingShell label="drink soon" className="flex flex-col gap-4">
      <p className="t-screen m-0 text-ink">Drink soon</p>
      <ShellBlocks className="flex flex-col overflow-hidden rounded-lg bg-card">
        {ROWS.map((width) => (
          <div
            key={width}
            className="flex min-h-16 items-center gap-3 px-4 py-2"
          >
            <Skeleton className="size-10 shrink-0 rounded-sm" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Skeleton className={`h-3.5 ${width}`} />
              <Skeleton className="h-2.5 w-[40%]" />
            </div>
          </div>
        ))}
      </ShellBlocks>
    </LoadingShell>
  );
}
