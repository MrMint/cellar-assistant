"use client";

import { useRef, useState } from "react";
import { useClient, useMutation, useQuery } from "urql";
import { BottomSheet } from "@/components/app/BottomSheet";
import { CountRow } from "@/components/app/CountRow";
import { TypeGlyph } from "@/components/app/TypeChip";
import {
  readUnsaved,
  sayUnsaved,
} from "@/components/capture/which-one/unsaved";
import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import type { OnboardingDefaults } from "@/components/common/OnboardingWizard/adapter";
import { draftAdder } from "@/components/common/OnboardingWizard/draft-batch";
import {
  AlreadyAddedError,
  whyRefused,
} from "@/components/common/OnboardingWizard/draft-bottles";
import { SaveDraftMutation } from "@/components/common/OnboardingWizard/queries";
import { useAlreadyAdded } from "@/components/common/OnboardingWizard/use-already-added";
import {
  AddToSheet,
  type DraftCellar,
} from "@/components/drafts/FinishOneSheet";
import { ConfirmNeedsDetailsDraftMutation } from "@/components/drafts/queries";
import { unitNoun } from "@/components/item/add-to-cellar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { ResolveOnboardingCandidateMutation, WhichOneQuery } from "../queries";
import { AskHead } from "./AskHead";
import {
  type AddedNew,
  type AddedNewBottles,
  addNew,
  addNewBottles,
} from "./add-new";
import {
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
import { readsSoon } from "./read-soon";
import { useDraftCount } from "./use-draft-count";
import { candidateRows, type WhichOneRow } from "./which-one-rows";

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
  /**
   * R-38: where it could go. With them, the primary asks first when there is
   * no `cellarId`.
   */
  cellars?: readonly DraftCellar[];
  /**
   * The label's vintage was added as an item of its own. `into` is where it
   * went: null for no cellar.
   */
  onAddedRead: (
    added: (AddedNew | AddedNewBottles) & { name: string },
    into: string | null,
  ) => void;
  /** A bottle of the look-alike was added. */
  onAddedCandidate: (filed: FiledCandidate, into: string | null) => void;
  /**
   * Where drinks wait (a bar): the primary only says which it is, and the
   * strip then asks what to do with it. Nothing is added here.
   */
  onPick?: (picked: WhichOneRow | "read") => void;
  /**
   * `Not this`: the read becomes New (Capture-Camera `add-new`), as many as
   * were picked here (R-401).
   */
  onNotThis: (quantity: number) => void;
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
  cellars,
  photo,
  itemType,
  defaults,
  onAddedRead,
  onAddedCandidate,
  onPick,
  onNotThis,
  onEdit,
}: IsThisSheetProps) {
  const [{ data, fetching }] = useQuery({
    query: WhichOneQuery,
    variables: { onboardingId },
    pause: !open,
    requestPolicy: "cache-and-network",
  });
  const [, resolveCandidate] = useMutation(ResolveOnboardingCandidateMutation);
  const [, confirmOnboarding] = useMutation(ConfirmNeedsDetailsDraftMutation);
  const [, saveDraft] = useMutation(SaveDraftMutation);
  const [busy, setBusy] = useState<"primary" | "not" | "edit" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const client = useClient();
  const refresh = useBackgroundRefresh();
  const alreadyAdded = useAlreadyAdded();
  const running = useRef(false);
  /** The look-alike being filed, when it is one. */
  const filing = useRef<string | undefined>(undefined);
  // R-38: the primary asked where; the answer stands for a retry.
  const [placing, setPlacing] = useState(false);
  const placed = useRef<string | null | undefined>(undefined);

  const session = unwrapResult(data?.itemOnboarding, "ItemOnboarding");
  const onboarding = session.ok ? session.data : null;
  const { count, setCount, stop } = useDraftCount(
    onboardingId,
    onboarding?.quantity,
  );
  // R-38: none for the one answer that is no cellar.
  const bottled =
    cellarId !== null || (cellars !== undefined && placed.current !== null);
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
          count: bottled ? count : 1,
          ...(row.year === undefined ? {} : { year: row.year }),
        });

  const resolve: ResolveCandidate = (variables) => resolveCandidate(variables);

  const run = async (
    which: "primary" | "not" | "edit",
    act: () => Promise<void>,
  ) => {
    // Not `busy`: a second tap can come before it is drawn.
    if (running.current) return;
    running.current = true;
    setBusy(which);
    setProblem(null);
    try {
      await act();
      onOpenChange(false);
    } catch (caught) {
      const failure = await whyRefused(
        client,
        onboardingId,
        caught,
        filing.current,
      );
      feedback("refuse");
      if (failure instanceof AlreadyAddedError) {
        alreadyAdded.say(failure);
        return;
      }
      setProblem(
        failure instanceof Error ? failure.message : "That wasn't saved.",
      );
    } finally {
      running.current = false;
      setBusy(null);
    }
  };

  const pick = () =>
    run("primary", async () => {
      if (row === undefined || primary === null) return;
      if (primary.kind === "add-read") {
        await answerNone({ resolve, onboardingId });
      }
      feedback("press");
      onPick?.(primary.kind === "add-read" ? "read" : row);
    });

  const accept = () => {
    if (onPick !== undefined) {
      void pick();
      return;
    }
    if (
      cellarId === null &&
      cellars !== undefined &&
      placed.current === undefined
    ) {
      feedback("press");
      setPlacing(true);
      return;
    }
    void addTo(cellarId ?? placed.current ?? null);
  };

  const addTo = (into: string | null) =>
    run("primary", async () => {
      if (row === undefined || primary === null) return;
      if (primary.kind === "add-candidate") {
        filing.current = row.item.id;
        const filed = await fileCandidate({
          add: draftAdder(client, readsSoon(client), onboardingId, row.item),
          resolve,
          onboardingId,
          cellarId: into,
          item: row.item,
          candidates: [row.item],
          quantity: count ?? 1,
        });
        stop();
        refresh();
        feedback("success");
        onAddedCandidate(filed, into);
        return;
      }
      filing.current = undefined;
      if (defaults === undefined) throw new Error("The read isn't here.");
      // The look-alike is not it: say so, then add the label as it reads. An
      // add into a cellar says so itself, with the fields it saves.
      if (into === null) await answerNone({ resolve, onboardingId });
      const asRead = {
        confirm: (variables: Parameters<typeof confirmOnboarding>[0]) =>
          confirmOnboarding(variables),
        onboardingId,
        itemType,
        defaults,
      };
      const added =
        into === null
          ? await addNew({ ...asRead, cellarId: null })
          : await addNewBottles({
              ...asRead,
              client,
              save: (variables) => saveDraft(variables),
              cellarId: into,
              quantity: count ?? 1,
            });
      stop();
      refresh();
      feedback("success");
      void readUnsaved(client, {
        onboardingId: onboardingId,
        item: { id: added.itemId, type: added.itemType },
      }).then(
        (unsaved) => sayUnsaved(added.itemType, unsaved),
        () => {},
      );
      onAddedRead({ ...added, name: read.name || row.item.name }, into);
    });

  const notThis = () =>
    run("not", async () => {
      await answerNone({ resolve, onboardingId });
      feedback("press");
      onNotThis(count ?? 1);
    });

  const edit = () =>
    run("edit", async () => {
      await answerNone({ resolve, onboardingId });
      feedback("press");
      onEdit();
    });

  // Which of the two it is, by its year when that is what differs.
  const pickedYear = primary?.kind === "add-read" ? read.year : row?.year;
  const pickWords = {
    label: pickedYear === undefined ? "It’s this" : `It’s the ${pickedYear}`,
    name: `It’s the ${[pickedYear, row?.item.name].filter(Boolean).join(" ")}`,
  };

  const held = row === undefined ? null : heldLine(row.bottlesHere, cellarName);

  return (
    <>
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
          {bottled && row !== undefined && onPick === undefined && (
            <CountRow
              value={count}
              onChange={setCount}
              noun={unitNoun(itemType)}
              busy={busy !== null}
            />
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
              disabled={
                primary === null ||
                (onPick === undefined && bottled && count === null)
              }
              aria-busy={busy === "primary" || undefined}
              aria-label={
                onPick === undefined ? primary?.ariaLabel : pickWords.name
              }
              onClick={accept}
              className="relative h-11 flex-1"
            >
              <span className={cn(busy === "primary" && "invisible")}>
                {onPick === undefined
                  ? (primary?.label ?? "Add")
                  : pickWords.label}
              </span>
              {busy === "primary" && (
                <Spinner
                  aria-hidden
                  className="absolute inset-0 m-auto size-4"
                />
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
      <AddToSheet
        open={open && placing}
        onOpenChange={(next) => {
          if (!next) setPlacing(false);
        }}
        cellars={cellars ?? []}
        value={undefined}
        onPick={(into) => {
          placed.current = into;
          setPlacing(false);
          void addTo(into);
        }}
      />
    </>
  );
}
