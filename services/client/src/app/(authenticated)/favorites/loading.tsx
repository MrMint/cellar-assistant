import { ListPageShell } from "@/components/app/RouteShells";

/** `/favorites` (Social-Lists pinned page): the title and count, the type strip, the rows. */
export default function Loading() {
  return (
    <ListPageShell label="favorites" title="Favorites" controls={["segment"]} />
  );
}
