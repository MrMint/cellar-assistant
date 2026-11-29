import { FormPageShell } from "@/components/app/RouteShells";

/** A list's details: its name as the title (a block), then `TierListForm`. */
export default function Loading() {
  return <FormPageShell label="the list" fields={4} />;
}
