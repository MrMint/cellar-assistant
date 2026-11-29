import { FormPageShell } from "@/components/app/RouteShells";

/** `/tier-lists/add`: "New list" and `TierListForm`. */
export default function Loading() {
  return (
    <FormPageShell
      label="the form"
      title="New list"
      fields={3}
      className="max-w-[600px]"
    />
  );
}
