import { ListPageShell } from "@/components/app/RouteShells";

/** `/to-finish`: the cellar chips and the To finish rows. */
export default function Loading() {
  return (
    <ListPageShell label="drafts" title="To finish" controls={["chips"]} />
  );
}
