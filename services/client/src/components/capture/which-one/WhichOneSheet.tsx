"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery } from "urql";
import { BottomSheet } from "@/components/app/BottomSheet";
import { AI } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { TypeGlyph } from "@/components/app/TypeChip";
import { useNavigate } from "@/components/app/useNavigate";
import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import { finishedHref } from "@/components/common/OnboardingWizard/adapter";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { AddItemToCellarFromItemMutation } from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { ResolveOnboardingCandidateMutation, WhichOneQuery } from "../queries";
import { AskHead, whichOneSub } from "./AskHead";
import { useDuplicateChecked } from "./checked";
import {
  type AddBottle,
  answerNone,
  type CandidateItem,
  type FiledCandidate,
  fileCandidate,
  type ResolveCandidate,
} from "./file-candidate";
import { candidateRows, candidateWord } from "./which-one-rows";

export type WhichOneSheetProps = {
  /** The session whose read matched several catalogue items. */
  onboardingId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Where the bottle goes: the camera title's cellar. Absent, the cellar
   * the session was aimed at; with neither, the item is picked with no
   * bottle filed.
   */
  cellarId?: string | null;
  /** That cellar's name, for `In Home Cellar already` on a single hit. */
  cellarName?: string;
  /** The photo as taken, when the page still has it. */
  photo?: string;
  /**
   * F-27: what the strip already says of the read (its kind, maker and
   * name), for the head while the server's read has none or is loading.
   */
  read?: { itemType?: ApiItemType; maker?: string; name?: string };
  /**
   * Added: the camera puts it on its strip. Absent, a toast says so, with
   * View to the item.
   */
  onAdded?: (filed: FiledCandidate) => void;
  /**
   * None of these: the candidates are cleared and the draft is finished by
   * hand. Absent, the draft opens on the capture page (`/add?draft=`).
   */
  onNoneOfThese?: () => void;
  /**
   * Either answer saved (added or None of these), beside the defaults: To
   * finish takes the row off its list.
   */
  onAnswered?: () => void;
};

/**
 * MC-whichone-sheet (ADD-41, H5-3, PLC-78): `Which one?` — my photo, what the
 * read is sure of, then the catalogue's look-alikes as rows ending in `Add`
 * or `Add one more` (a bottle of it is already in that cellar). Footer:
 * `Finish later` (closes; the photo stays on the strip and in To finish) and
 * `None of these` (the draft sheet).
 *
 * Driven by the candidate list and its order alone: no confidence threshold
 * decides what shows, so the list may be one row (`quick-add`, titled
 * `In Home Cellar already` when it is there) or four.
 */
export function WhichOneSheet({
  onboardingId,
  open,
  onOpenChange,
  cellarId,
  cellarName,
  photo,
  read,
  onAdded,
  onNoneOfThese,
  onAnswered,
}: WhichOneSheetProps) {
  const navigate = useNavigate();
  // F-9 (FR-2): the words only when the check answered for this read.
  const ranked = useDuplicateChecked(onboardingId, open);
  const [{ data, fetching, error }, refetch] = useQuery({
    query: WhichOneQuery,
    variables: { onboardingId },
    pause: !open,
    requestPolicy: "cache-and-network",
  });
  const [, addBottle] = useMutation(AddItemToCellarFromItemMutation);
  const [, resolveCandidate] = useMutation(ResolveOnboardingCandidateMutation);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // One bottle id per sheet: a retried Add after a refused answer files the
  // same bottle again, not a second one.
  const bottleId = useMemo(() => crypto.randomUUID(), []);

  const session = unwrapResult(data?.itemOnboarding, "ItemOnboarding");
  const onboarding = session.ok ? session.data : null;
  const target =
    cellarId === undefined ? (onboarding?.cellarId ?? null) : cellarId;
  const rows = onboarding === null ? [] : candidateRows(onboarding, target);
  const candidates: CandidateItem[] = rows.map((row) => row.item);
  const single = rows.length === 1 ? rows[0] : undefined;
  const title =
    single?.inCellar === true && cellarName !== undefined
      ? `In ${cellarName} already`
      : "Which one?";
  const shownPhoto = photo ?? onboarding?.imageUrl ?? undefined;
  const readKind = (onboarding?.itemType ?? read?.itemType) as
    | ApiItemType
    | null
    | undefined;
  const sub = whichOneSub({
    kind: readKind == null ? undefined : itemTypeLabel(readKind),
    maker: onboarding?.displayMaker || read?.maker,
    name: onboarding?.displayName || read?.name,
  });

  const add: AddBottle = (variables) => addBottle(variables);
  const resolve: ResolveCandidate = (variables) => resolveCandidate(variables);

  const choose = async (item: CandidateItem) => {
    if (busy !== null) return;
    setBusy(item.id);
    setProblem(null);
    try {
      const filed = await fileCandidate({
        add,
        resolve,
        onboardingId,
        cellarId: target,
        item,
        candidates,
        mintId: () => bottleId,
      });
      feedback("success");
      onAnswered?.();
      // The answer first, then the close: a caller can tell a close that
      // answered from Finish later.
      if (onAdded !== undefined) onAdded(filed);
      else {
        const href = finishedHref({
          type: item.type,
          itemId: item.id,
          ...(target === null || filed.cellarItemId === undefined
            ? {}
            : { cellarId: target, cellarItemId: filed.cellarItemId }),
        });
        notify(`Added ${item.name}`, {
          actionLabel: "View",
          undo: () => navigate.push(href),
        });
      }
      onOpenChange(false);
    } catch (failure) {
      feedback("refuse");
      setProblem(
        failure instanceof Error
          ? failure.message
          : "That bottle wasn't added.",
      );
    } finally {
      setBusy(null);
    }
  };

  const none = async () => {
    if (busy !== null) return;
    setBusy("none");
    setProblem(null);
    try {
      await answerNone({ resolve, onboardingId });
      feedback("press");
      onAnswered?.();
      if (onNoneOfThese !== undefined) onNoneOfThese();
      else navigate.push(`/add?draft=${onboardingId}`);
      onOpenChange(false);
    } catch (failure) {
      feedback("refuse");
      setProblem(
        failure instanceof Error
          ? failure.message
          : "That answer wasn't saved.",
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      hideTitle
      footer={
        <div className="grid grid-cols-2 gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Finish later
          </Button>
          <Button
            variant="ghost"
            aria-busy={busy === "none" || undefined}
            onClick={() => void none()}
          >
            None of these
          </Button>
        </div>
      }
    >
      <div data-slot="which-one" className="flex flex-col gap-3 pb-2">
        <AskHead
          photo={shownPhoto}
          title={title}
          sub={sub}
          from="Read from the label"
        />
        {problem !== null && (
          <p role="alert" className="t-cap text-danger">
            {problem}
          </p>
        )}
        {onboarding === null ? (
          fetching ? (
            <Skeleton className="h-32 w-full rounded-lg" />
          ) : (
            <div className="flex flex-col items-start gap-2">
              <p role="alert" className="t-body text-ink-2">
                {session.ok === false && !error
                  ? session.error.message
                  : "Couldn’t load the look-alikes."}
              </p>
              <Button
                variant="outline"
                onClick={() => refetch({ requestPolicy: "network-only" })}
              >
                Try again
              </Button>
            </div>
          )
        ) : rows.length === 0 ? (
          <p className="t-body text-ink-2">
            Nothing in the catalog looks like it any more. None of these
            finishes it by hand.
          </p>
        ) : (
          <ul
            aria-label="Look-alikes"
            className="flex flex-col overflow-hidden rounded-lg bg-card"
          >
            {rows.map((row, index) => {
              const verb = row.inCellar ? "Add one more" : "Add";
              // Decisions G: one word on the first row, from the duplicate
              // check's order (none when it did not run: closeness is no claim).
              const word =
                index === 0 && ranked ? candidateWord(row.confidence) : null;
              return (
                <li
                  key={row.item.id}
                  className={cn(index > 0 && "border-rule border-t")}
                >
                  {/* Each row is one button (the board's whole-row target). */}
                  <button
                    type="button"
                    aria-busy={busy === row.item.id || undefined}
                    aria-label={`${verb}, ${row.item.name}${word === null ? "" : `, ${word.toLowerCase()}`}`}
                    onClick={() => void choose(row.item)}
                    className="flex min-h-14 w-full items-center gap-3 py-2 pr-2 pl-3 text-left outline-none focus-visible:outline-2 focus-visible:outline-act-ink active:bg-raised"
                  >
                    <span
                      aria-hidden
                      className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-raised text-ink-2"
                    >
                      {row.photo === undefined ? (
                        <TypeGlyph
                          type={row.item.type as ApiItemType}
                          className="size-5"
                        />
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
                      {word !== null && (
                        <span className="t-micro flex items-center gap-1 text-ink">
                          <AI aria-hidden className="size-3.5" />
                          {word}
                        </span>
                      )}
                      <span className="line-clamp-2 text-[16.5px] leading-[22px] text-ink">
                        {row.item.name}
                      </span>
                      {row.meta !== "" && (
                        <span className="t-cap truncate text-ink-2">
                          {row.meta}
                        </span>
                      )}
                    </span>
                    <span
                      aria-hidden
                      className="t-head relative flex min-h-11 shrink-0 items-center px-2 text-act-ink"
                    >
                      <span className={cn(busy === row.item.id && "invisible")}>
                        {verb}
                      </span>
                      {busy === row.item.id && (
                        <Spinner className="absolute inset-0 m-auto size-4" />
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </BottomSheet>
  );
}
