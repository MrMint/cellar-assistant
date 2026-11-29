import { ListPageShell } from "@/components/app/RouteShells";

/** `/needs-details`: the cellar chips and the draft rows. */
export default function Loading() {
  return (
    <ListPageShell label="drafts" title="Needs details" controls={["chips"]} />
  );
}
