import { ListPageShell } from "@/components/app/RouteShells";

/** `/rankings` (Social-Lists pinned page): the title and count, the type strip, the rows. */
export default function Loading() {
  return (
    <ListPageShell label="rankings" title="Top rated" controls={["segment"]} />
  );
}
