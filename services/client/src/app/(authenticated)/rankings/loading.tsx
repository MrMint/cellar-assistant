import { ListPageShell } from "@/components/app/RouteShells";

/** `/rankings` ("Top rated"): whose scores, the type chips, the ranked rows. */
export default function Loading() {
  return (
    <ListPageShell
      label="rankings"
      title="Top rated"
      actions={1}
      wide
      controls={["segment", "chips"]}
      caption
    />
  );
}
