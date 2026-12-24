"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "urql";
import { TypeGlyph } from "@/components/app/TypeChip";
import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import { hitVerb } from "@/components/item/add-to-cellar";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { getNextPlaceholder } from "@/utilities";
import type { ExistingItem } from "./adapter";
import {
  type CatalogCandidate,
  normalizeName,
  TYPE_AHEAD_MIN,
  typeAheadLine,
  typeAheadMatch,
} from "./catalog-match";
import {
  CATALOG_MATCH_LIMIT,
  CATALOG_MATCH_MAX_DISTANCE,
  OnboardingCatalogMatchQuery,
} from "./queries";
import { candidateOf } from "./typed-match";

/** How long typing pauses before the catalog is asked. */
const TYPE_AHEAD_DELAY_MS = 300;

/**
 * F-60 (board add-bottle-17): under Name, the catalog item the person is
 * typing, as one row with "Add". A tap files another bottle of it (or opens
 * it, with no cellar) through the machine's match path; nothing is created.
 * CAPTURE-40: every kind is searched, not only the chosen one, and the pick
 * brings its own kind, so the row names a kind that isn't the chosen one.
 * Quiet while the name is short, while the search is out, and when nothing
 * fits.
 */
export function TypeAheadRow({
  type,
  name,
  inCellar,
  quantity = 1,
  excludeItemIds,
  disabled,
  onAdd,
  onCheckIn,
}: {
  type: ApiItemType;
  name: string;
  inCellar: boolean;
  /** How many the tap adds: the count row's. */
  quantity?: number;
  excludeItemIds: readonly string[];
  disabled?: boolean;
  onAdd: (match: ExistingItem) => void;
  /** LB29: beside "Add", where the form has a Check in of its own. */
  onCheckIn?: (match: CatalogCandidate) => void;
}) {
  const [text, setText] = useState("");
  useEffect(() => {
    const next = normalizeName(name);
    const timer = setTimeout(() => setText(next), TYPE_AHEAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [name]);
  const short = text.replace(/\s/g, "").length < TYPE_AHEAD_MIN;
  const [{ data }] = useQuery({
    query: OnboardingCatalogMatchQuery,
    variables: {
      text,
      first: CATALOG_MATCH_LIMIT,
      limit: CATALOG_MATCH_LIMIT,
      maxDistance: CATALOG_MATCH_MAX_DISTANCE,
    },
    pause: short,
  });
  const match = useMemo(() => {
    const result = data?.itemSearch;
    if (short || result?.__typename !== "ItemSearchConnection") return null;
    const candidates = result.edges.map(({ node }) => candidateOf(node));
    // The chosen kind's match wins over another kind's.
    candidates.sort(
      (a, b) => Number(b.type === type) - Number(a.type === type),
    );
    return typeAheadMatch({ typed: name, candidates, excludeItemIds });
  }, [data, short, name, type, excludeItemIds]);
  if (match === null) return null;
  const line = [
    ...(match.type === type ? [] : [itemTypeLabel(match.type)]),
    typeAheadLine(match) ?? "",
  ]
    .filter((part) => part !== "")
    .join(" · ");
  const add = (
    <Button
      type="button"
      variant="outline"
      className={cn(onCheckIn !== undefined && "flex-1")}
      disabled={disabled}
      aria-label={`${inCellar ? hitVerb(quantity) : "Use"}, ${match.item.name}`}
      onClick={() => {
        feedback("press");
        onAdd(match);
      }}
    >
      {inCellar ? hitVerb(quantity) : "Use"}
    </Button>
  );
  return (
    <div
      data-slot="type-ahead-match"
      className="flex flex-col gap-2 rounded-lg bg-raised p-2"
    >
      <div className="flex items-center gap-3">
        {match.item.displayImageUrl === undefined ? (
          <span className="flex size-12 shrink-0 items-center justify-center rounded-md bg-card">
            <TypeGlyph type={match.type} className="size-5" />
          </span>
        ) : (
          <Image
            src={match.item.displayImageUrl}
            alt=""
            width={96}
            height={96}
            placeholder={getNextPlaceholder(match.item.placeholder)}
            className="size-12 shrink-0 rounded-md object-cover"
          />
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="t-head truncate text-ink">{match.item.name}</span>
          {line !== "" && (
            <span className="t-cap truncate text-ink-2">{line}</span>
          )}
        </span>
        {onCheckIn === undefined && add}
      </div>
      {onCheckIn !== undefined && (
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            className="flex-1"
            disabled={disabled}
            aria-label={`Check in, ${match.item.name}`}
            onClick={() => {
              feedback("press");
              onCheckIn(match);
            }}
          >
            Check in
          </Button>
          {add}
        </div>
      )}
    </div>
  );
}
