import { ListPageShell } from "@/components/app/RouteShells";

/** `/activity`'s shell while its first page is read. */
export default function Loading() {
  // Home-desktop `activity-loading`: the whose chips over skeleton rows.
  return (
    <ListPageShell
      label="activity"
      title="Activity"
      controls={["chips"]}
      leading
    />
  );
}
