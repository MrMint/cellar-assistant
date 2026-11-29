import { ListPageShell } from "@/components/app/RouteShells";

/** `/want-to-try`: the count, the segment and the saved rows. */
export default function Loading() {
  return (
    <ListPageShell
      label="want to try"
      title="Want to try"
      controls={["segment"]}
      caption
    />
  );
}
