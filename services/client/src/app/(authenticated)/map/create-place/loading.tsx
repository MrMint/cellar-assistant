import { FormPageShell } from "@/components/app/RouteShells";

/** `/map/create-place`: its "Add a place" heading and the form. */
export default function Loading() {
  return (
    <FormPageShell
      label="the form"
      title="Add a place"
      back={false}
      fields={4}
      className="max-w-[600px]"
    />
  );
}
