"use client";

import { Link, type LinkProps } from "@/components/app/Link";
import { useOpenAdd } from "@/components/app/overlays/app-keys";

/**
 * "Add an item" on one cellar's shelf (DESK-5). On a phone it is the
 * cellar's own capture page. From `md`, where the shell provides the Add
 * dialog, it is `/add?cellar=`, which the shell answers by opening that
 * dialog over this shelf, set to this cellar.
 */
export function AddHereLink({
  cellarId,
  ...props
}: Omit<LinkProps, "href"> & { cellarId: string }) {
  const dialog = useOpenAdd() !== null;
  return (
    <Link
      {...props}
      href={
        dialog
          ? `/add?cellar=${encodeURIComponent(cellarId)}`
          : `/cellars/${cellarId}/items/add`
      }
      underline="none"
    />
  );
}
