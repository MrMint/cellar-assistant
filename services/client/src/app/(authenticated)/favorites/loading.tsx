import { ListPageShell } from "@/components/app/RouteShells";

/** `/favorites` ("Loved"): the segment, the type chips and the tile grid. */
export default function Loading() {
  return (
    <ListPageShell
      label="loved drinks"
      title="Favorites"
      controls={["segment", "chips"]}
      body="tiles"
    />
  );
}
