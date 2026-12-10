import { CaptureShell } from "@/components/capture/CaptureShell";

/**
 * `/add/import` opens over the Add surface, so while its cellars load the
 * surface's own shell (X06) stands in, as it does for `/add`.
 */
export default function ImportLoading() {
  return <CaptureShell />;
}
