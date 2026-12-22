"use client";

import { Link, type LinkProps } from "@/components/app/Link";
import { useOpenAdd } from "@/components/app/overlays/app-keys";
import { importHref } from "@/components/capture/add/cold-add";

/**
 * "Add an item" on one cellar's shelf (DESK-5). On a phone it is the
 * cellar's own capture page. From `md`, where the shell provides the Add
 * dialog, it is `/add?cellar=`, which the shell answers by opening that
 * dialog over this shelf, set to this cellar. With a `name` (a search that
 * found nothing) it is Type it with that name filled in, at every width
 * (CELLAR-17): the camera has nowhere to put it.
 */
export function AddHereLink({
  cellarId,
  name,
  ...props
}: Omit<LinkProps, "href"> & { cellarId: string; name?: string }) {
  const dialog = useOpenAdd() !== null;
  return (
    <Link
      {...props}
      href={
        name !== undefined
          ? `${importHref("type", cellarId)}&name=${encodeURIComponent(name)}`
          : dialog
            ? `/add?cellar=${encodeURIComponent(cellarId)}`
            : `/cellars/${cellarId}/items/add`
      }
      underline="none"
    />
  );
}
