import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { AppBar } from "@/components/app/AppBar";
import { ErrorState } from "@/components/app/EmptyState";
import { canAddToCellar } from "@/components/cellar/adapter";
import { EditCellarClient } from "@/components/cellar/EditCellarClient";
import { isNotFound, unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { getServerUser, getViewerId } from "@/utilities/auth-server";
import { CellarsIndex } from "../../(list)/CellarsIndex";
import { CellarEditQuery } from "./query";

/**
 * `/cellars/[cellarId]/edit` — the old `EditCellarClient` (`82450ad1`).
 *
 * The old page had no owner check (§7): anyone who could see a cellar got a
 * form whose save then failed. `updateCellar` is the authority; this gate is
 * the courtesy of not offering a form that cannot work. The form is Edit
 * cellar's sheet, open over the page (CEL-15); the shelf opens the same sheet
 * in place (`EditCellarSheet`).
 */
/** One edit read per request, for the page and its title (X21). */
const loadCellarEdit = cache((cellarId: string) =>
  apiServerQuery(CellarEditQuery, { cellarId }),
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ cellarId: string }>;
}): Promise<Metadata> {
  const { cellarId } = await params;
  const result = unwrapResult(
    (await loadCellarEdit(cellarId)).cellar,
    "Cellar",
  );
  return { title: result.ok ? `Edit ${result.data.name}` : "Edit cellar" };
}

export default async function EditCellar({
  params,
}: {
  params: Promise<{ cellarId: string }>;
}) {
  const { cellarId } = await params;
  const [data, viewerId] = await Promise.all([
    loadCellarEdit(cellarId),
    getViewerId(),
  ]);

  const result = unwrapResult(data.cellar, "Cellar");
  if (!result.ok) {
    // §1.6: "no such cellar" and "not yours to see" are the same answer.
    if (isNotFound(result.error)) notFound();
    return (
      <ErrorState
        title="Can't open this cellar"
        reason={result.error.message}
      />
    );
  }

  const cellar = result.data;
  // X21: the page's h1 (the generateMetadata title's words), and Back to
  // the cellar on a cold open.
  const bar = (
    <AppBar title={cellar.name} parent={`/cellars/${cellar.id}/items`} />
  );
  if (!canAddToCellar(cellar, viewerId)) {
    return (
      <div className="flex flex-col gap-4">
        {bar}
        <p className="t-body m-0 text-ink-2">
          Only its owners can edit this cellar.
        </p>
      </div>
    );
  }

  const coOwners = cellar.coOwners.edges.map((edge) => edge.node);
  const viewer = await viewerProfile(viewerId, cellar.createdById, coOwners);

  // F-162 (FI2-30): the sheet opens over the Cellars index, as the board
  // draws it, not over an empty page. The index carries its own h1.
  return (
    <>
      <CellarsIndex />
      <EditCellarClient
        cellar={{
          id: cellar.id,
          name: cellar.name,
          privacy: cellar.privacy,
          createdById: cellar.createdById,
          coOwnerIds: cellar.coOwnerIds,
          coOwners,
          itemCount: cellar.itemCount,
          finishedCount: cellar.finishedCount,
          itemCounts: cellar.itemCounts,
        }}
        viewer={viewer}
      />
    </>
  );
}

type Profile = { id: string; displayName: string; avatarUrl: string | null };

/**
 * The editing viewer as a co-owner option, without a `me` round trip: an
 * owner who is not the creator is one of the cellar's co-owners, whose
 * profile the edit read already carries. The creator is never an option
 * (`editCoOwnerOptions`), so only the id matters. A co-owner past the first
 * page of `coOwners` falls back to the session's own name.
 */
async function viewerProfile(
  viewerId: string,
  createdById: string,
  coOwners: readonly {
    id: string;
    displayName: string;
    avatarUrl?: string | null;
  }[],
): Promise<Profile> {
  const coOwner = coOwners.find((profile) => profile.id === viewerId);
  if (coOwner !== undefined) {
    return {
      id: coOwner.id,
      displayName: coOwner.displayName,
      avatarUrl: coOwner.avatarUrl ?? null,
    };
  }
  if (viewerId === createdById) {
    return { id: viewerId, displayName: "", avatarUrl: null };
  }
  const user = await getServerUser();
  return {
    id: user.id,
    displayName: user.displayName ?? user.email,
    avatarUrl: user.avatarUrl ?? null,
  };
}
