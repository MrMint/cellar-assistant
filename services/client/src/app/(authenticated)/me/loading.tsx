import { MeHubShell } from "@/components/user/MeHub";
import { MeBack } from "./MeBack";

/** The Me tab's shell (X24): the hub's fixed rows, the viewer's header to come. */
export default function MeLoading() {
  return (
    <>
      <MeBack />
      <MeHubShell />
    </>
  );
}
