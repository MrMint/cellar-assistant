import { ListPageShell } from "@/components/app/RouteShells";

/** `/needs-details` redirects to `/to-finish` (L1): its shell, while it does. */
export default function Loading() {
  return (
    <ListPageShell label="drafts" title="To finish" controls={["chips"]} />
  );
}
