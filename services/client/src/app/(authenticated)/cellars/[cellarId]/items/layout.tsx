import { notFound } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { GetCellarInfoQuery } from "@/components/cellar/fragments";
import { isNotFound, unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import Loading from "./loading";

/**
 * D24's 404 for `/cellars/[cellarId]/items` and everything under it.
 *
 * The page calls `notFound()` too, but it renders inside this segment's
 * `loading.tsx` boundary, which streams — by the time the page throws, the
 * response has gone out as a 200 (the UX lane, 2026-10-08: a private, missing
 * or malformed cellar's items page answered 200 with the generic title, where
 * `/cellars/<id>` answered 404). A layout renders outside its own segment's
 * loading boundary, so a `notFound()` here is a real 404. The page asks the
 * same query again, which the per-request client answers from its cache.
 */
async function CellarItemsLayoutGate({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ cellarId: string }>;
}) {
  const { cellarId } = await params;
  const data = await apiServerQuery(GetCellarInfoQuery, { cellarId });
  const result = unwrapResult(data.cellar, "Cellar");
  // §1.6: "no such cellar" and "not yours to see" are one answer. Any other
  // failure is the page's to report.
  if (!result.ok && isNotFound(result.error)) notFound();
  return children;
}

/**
 * The gate streams behind this segment's own skeleton (Cache Components), so
 * the skeleton is part of the route's static shell and paints at once. Under
 * Cache Components the shell's first byte fixes the status at 200, so a
 * missing or hidden row is the not-found page with a `noindex` tag rather
 * than a 404 status (bundled docs: 03-file-conventions/loading.md, "Status
 * codes"); the page still reads nothing until the gate has answered.
 */
export default function CellarItemsLayout(props: {
  children: ReactNode;
  params: Promise<{ cellarId: string }>;
}) {
  return (
    <Suspense fallback={<Loading />}>
      <CellarItemsLayoutGate {...props} />
    </Suspense>
  );
}
