import { FormPageShell } from "@/components/app/RouteShells";

/** `/users/edit`: "Edit profile", the avatar and the name. */
export default function Loading() {
  return (
    <FormPageShell
      label="your profile"
      title="Edit profile"
      fields={2}
      className="max-w-[480px]"
    />
  );
}
