import { ListPageShell } from "@/components/app/RouteShells";

/** `/want-to-try` (Social-Lists pinned page): the title and count, the type strip, the rows. */
export default function Loading() {
  return (
    <ListPageShell
      label="want to try"
      title="Want to try"
      controls={["segment"]}
    />
  );
}
