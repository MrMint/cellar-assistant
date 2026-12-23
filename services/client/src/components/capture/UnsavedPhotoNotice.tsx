"use client";

import { useEffect, useState } from "react";
import { notify } from "@/components/app/notify";
import { useSession } from "@/lib/api/auth-client";
import { isAnyPhotoMarked, takeLostPhotos } from "./lost-photo";

/**
 * R-513 (LB43): the visit after the phone closed the app on a photo still
 * being sent says it wasn't saved. Mounted once, in the shell; the session is
 * asked for only where a mark was left.
 */
export function UnsavedPhotoNotice() {
  const [marked, setMarked] = useState(false);
  useEffect(() => setMarked(isAnyPhotoMarked()), []);
  return marked ? <Notice /> : null;
}

function Notice() {
  const { session } = useSession();
  const userId = session?.user?.id;
  useEffect(() => {
    if (userId === undefined) return;
    takeLostPhotos(userId)
      .then((lost) => {
        if (lost === 0) return;
        const one = lost === 1;
        notify(one ? "A photo wasn’t saved" : `${lost} photos weren’t saved`, {
          tone: "error",
          description: `The app closed before ${one ? "it was" : "they were"} sent. Take ${one ? "it" : "them"} again to add the ${one ? "drink" : "drinks"}.`,
        });
      })
      .catch(() => {});
  }, [userId]);
  return null;
}
