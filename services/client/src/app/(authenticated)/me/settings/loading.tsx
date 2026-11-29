import { ListPageShell } from "@/components/app/RouteShells";

/** `/me/settings`: its own shell, so the Me hub's shape no longer stands in for it. */
export default function Loading() {
  return <ListPageShell label="settings" title="Settings" />;
}
