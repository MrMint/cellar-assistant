import { FormPageShell } from "@/components/app/RouteShells";

/** `/recipes/new`: "New recipe" and the composer. */
export default function Loading() {
  return (
    <FormPageShell label="the recipe composer" title="New recipe" fields={3} />
  );
}
