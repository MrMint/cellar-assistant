"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery } from "urql";
import { BottomSheet } from "@/components/app/BottomSheet";
import { TypeGlyph } from "@/components/app/TypeChip";
import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import type { OnboardingDefaults } from "@/components/common/OnboardingWizard/adapter";
import { ConfirmNeedsDetailsDraftMutation } from "@/components/drafts/queries";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { AddItemToCellarFromItemMutation } from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { ResolveOnboardingCandidateMutation, WhichOneQuery } from "../queries";
import { AskHead } from "./AskHead";
import { type AddedNew, addNew } from "./add-new";
import {
  type AddBottle,
  answerNone,
  type FiledCandidate,
  fileCandidate,
  type ResolveCandidate,
} from "./file-candidate";
import {
  heldLine,
  type IsThisRead,
  isThisPrimary,
  readLine,
  readYear,
} from "./is-this";
import { candidateRows } from "./which-one-rows";

export type IsThisSheetProps = {
  onboardingId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The camera title's cellar when it was shot; null: no bottle filed. */
  cellarId: string | null;
  cellarName?: string;
  /** The photo as taken. */
  photo?: string;
  itemType: ApiItemType;
  /** The read, which `Add the <year>` creates the new vintage from. */
  defaults?: OnboardingDefaults;
  /** The label's vintage was added as an item of its own. */
  onAddedRead: (added: AddedNew & { name: string }) => void;
  /** A bottle of the look-alike was added. */
  onAddedCandidate: (filed: FiledCandidate) => void;
  /** `Not this`: the read becomes New (Capture-Camera `add-new`). */
  onNotThis: () => void;
  /** `Edit`: the draft with every field, filled from this read. */
  onEdit: () => void;
};

/**
 * `Is this it?` (decisions G, `Add-bottle-duplicate` `is-this-sheet`): the
 * read (photo, `2010 · Wine · Grão Vasco`, `✦ Read from the label`), a card
 * for the one look-alike (its year bold, so the difference is read first),
 * then one row: `Not this` · `Edit` · the primary. `Finish later` closes;
 * the photo stays on the strip and in To finish. Nothing is added without
 * the primary's tap (L6), and no number is shown.
 */
export function IsThisSheet({
  onboardingId,
  open,
  onOpenChange,
  cellarId,
  cellarName,
  photo,
  itemType,
  defaults,
  onAddedRead,
  onAddedCandidate,
  onNotThis,
  onEdit,
}: IsThisSheetProps) {
  const [{ data, fetching }] = useQuery({
    query: WhichOneQuery,
    variables: { onboardingId },
    pause: !open,
    requestPolicy: "cache-and-network",
  });
  const [, addBottle] = useMutation(AddItemToCellarFromItemMutation);
  const [, resolveCandidate] = useMutation(ResolveOnboardingCandidateMutation);
  const [, confirmOnboarding] = useMutation(ConfirmNeedsDetailsDraftMutation);
  const [busy, setBusy] = useState<"primary" | "not" | "edit" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // The same bottle ids on a retried Add after a refused answer, so it files
  // the same bottles again, not more.
  const bottleIds = useRef<string[]>([]);

  const session = unwrapResult(data?.itemOnboarding, "ItemOnboarding");
  const onboarding = session.ok ? session.data : null;
  const row =
    onboarding === null ? undefined : candidateRows(onboarding, cellarId)[0];
  const values = defaults?.values;
  const year = readYear(values?.attributes.vintage);
  const maker = defaults?.brandName.trim();
  const read: IsThisRead = {
    name: values?.name.trim() ?? "",
    itemType,
    ...(year === undefined ? {} : { year }),
    ...(maker === undefined || maker === "" ? {} : { maker }),
  };
  const primary =
    row === undefined
      ? null
      : isThisPrimary(read, {
          name: row.item.name,
          inCellar: row.inCellar,
          ...(row.year === undefined ? {} : { year: row.year }),
        });

  const resolve: ResolveCandidate = (variables) => resolveCandidate(variables);
  const add: AddBottle = (variables) => addBottle(variables);

  const run = async (
    which: "primary" | "not" | "edit",
    act: () => Promise<void>,
  ) => {
    if (busy !== null) return;
    setBusy(which);
    setProblem(null);
    try {
      await act();
      onOpenChange(false);
    } catch (failure) {
      feedback("refuse");
      setProblem(
        failure instanceof Error ? failure.message : "That wasn't saved.",
      );
    } finally {
      setBusy(null);
    }
  };

  const accept = () =>
    run("primary", async () => {
      if (row === undefined || primary === null) return;
      if (primary.kind === "add-candidate") {
        const filed = await fileCandidate({
          add,
          resolve,
          onboardingId,
          cellarId,
          item: row.item,
          candidates: [row.item],
          quantity: onboarding?.quantity,
          mintId: (index) => (bottleIds.current[index] ??= crypto.randomUUID()),
        });
        feedback("success");
        onAddedCandidate(filed);
        return;
      }
      if (defaults === undefined) throw new Error("The read isn't here.");
      // The look-alike is not it: say so, then add the label as it reads.
      await answerNone({ resolve, onboardingId });
      const added = await addNew({
        confirm: (variables) => confirmOnboarding(variables),
        onboardingId,
        itemType,
        defaults,
        cellarId,
      });
      feedback("success");
      onAddedRead({ ...added, name: read.name || row.item.name });
    });

  const notThis = () =>
    run("not", async () => {
      await answerNone({ resolve, onboardingId });
      feedback("press");
      onNotThis();
    });

  const edit = () =>
    run("edit", async () => {
      await answerNone({ resolve, onboardingId });
      feedback("press");
      onEdit();
    });

  const held = row === undefined ? null : heldLine(row.bottlesHere, cellarName);

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Is this it?"
      hideTitle
    >
      <div data-slot="is-this" className="flex flex-col gap-3 pb-2">
        <AskHead
          photo={photo}
          title="Is this it?"
          sub={readLine(read)}
          from="Read from the label"
        />
        {problem !== null && (
          <p role="alert" className="t-cap text-danger">
            {problem}
          </p>
        )}
        {row === undefined ? (
          fetching ? (
            <Skeleton className="h-20 w-full rounded-lg" />
          ) : (
            <p role="alert" className="t-body text-ink-2">
              Couldn’t load the look-alike.
            </p>
          )
        ) : (
          <div
            data-slot="is-this-candidate"
            className="flex items-center gap-3 rounded-lg bg-raised p-3"
          >
            <span
              aria-hidden
              className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-md bg-raised text-ink-2"
            >
              {row.photo === undefined ? (
                <TypeGlyph type={row.item.type} className="size-6" />
              ) : (
                // biome-ignore lint/performance/noImgElement: the catalogue photo's presigned URL.
                <img
                  src={row.photo}
                  alt=""
                  className="size-full object-cover"
                />
              )}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="t-head line-clamp-2 text-ink">
                {row.item.name}
              </span>
              <span className="t-cap text-ink-2">
                {row.year !== undefined && (
                  <b className="font-semibold text-ink">{row.year}</b>
                )}
                {row.year !== undefined && " · "}
                {itemTypeLabel(row.item.type)}
              </span>
              {held !== null && (
                <span className="t-cap text-ink-2">{held}</span>
              )}
            </span>
          </div>
        )}
        <div className="flex items-center gap-2">
          <Button
            variant="quiet-muted"
            aria-busy={busy === "not" || undefined}
            onClick={() => void notThis()}
            className="h-11 px-3"
          >
            Not this
          </Button>
          <Button
            variant="outline"
            aria-busy={busy === "edit" || undefined}
            onClick={() => void edit()}
            className="h-11 px-3.5"
          >
            Edit
          </Button>
          <Button
            disabled={primary === null}
            aria-busy={busy === "primary" || undefined}
            aria-label={primary?.ariaLabel}
            onClick={() => void accept()}
            className="relative h-11 flex-1"
          >
            <span className={cn(busy === "primary" && "invisible")}>
              {primary?.label ?? "Add"}
            </span>
            {busy === "primary" && (
              <Spinner aria-hidden className="absolute inset-0 m-auto size-4" />
            )}
          </Button>
        </div>
        <Button
          variant="quiet-muted"
          className="self-center"
          onClick={() => onOpenChange(false)}
        >
          Finish later
        </Button>
      </div>
    </BottomSheet>
  );
}
