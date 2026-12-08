"use client";

import { BottomSheet } from "@/components/app/BottomSheet";
import { ErrorIcon } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { DraftThumb } from "@/components/drafts/DraftThumb";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import { type FailedDraft, failedDraftDoors } from "./resume-failed";

/**
 * Capture-Place `resume-failed` (H5-3): a failed read reopened from To
 * finish. The photo (blurred: the read could not use it), `Couldn't read
 * this label`, an outlined `Try again` (a retry is an outline, R8 §4) and
 * `Type it`. No form (RA-2).
 */
export function ResumeFailedSheet({
  draft,
  imageUrl,
  open,
  onOpenChange,
}: {
  draft: FailedDraft;
  imageUrl?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const doors = failedDraftDoors(draft);
  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Couldn’t read this label"
      hideTitle
    >
      <div
        data-slot="resume-failed"
        className="flex flex-col items-center gap-3 pt-2 pb-4 text-center"
      >
        <DraftThumb
          imageUrl={imageUrl}
          blurred
          glyph={<ErrorIcon aria-hidden className="size-6 text-danger" />}
          className="size-24 rounded-md"
          sizes="96px"
        />
        <h2 className="t-head m-0 text-ink">Couldn’t read this label</h2>
        <div className="flex flex-col items-center gap-1">
          {doors.retryHref !== undefined && (
            <Button variant="outline" asChild>
              <Link
                href={doors.retryHref}
                underline="none"
                onClick={() => feedback("press")}
              >
                Try again
              </Link>
            </Button>
          )}
          <Button variant="quiet" asChild>
            <Link
              href={doors.typeHref}
              underline="none"
              onClick={() => feedback("press")}
            >
              Type it
            </Link>
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}
