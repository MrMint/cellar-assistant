"use client";

import { useMemo, useRef, useState } from "react";
import { useClient, useMutation, useQuery } from "urql";
import { AI, ChevronRight } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { TypeGlyph } from "@/components/app/TypeChip";
import { useNavigate } from "@/components/app/useNavigate";
import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import { finishedHref } from "@/components/common/OnboardingWizard/adapter";
import { draftAdder } from "@/components/common/OnboardingWizard/draft-batch";
import {
  AlreadyAddedError,
  addRefusedWords,
  CellarRefused,
  closedDraft,
  DraftClosedError,
  readDraftNow,
  whyRefused,
} from "@/components/common/OnboardingWizard/draft-bottles";
import { readFinishedDraft } from "@/components/common/OnboardingWizard/finished-draft";
import { watchAdd } from "@/components/common/OnboardingWizard/keep-left-read";
import { SettleAddMutation } from "@/components/common/OnboardingWizard/queries";
import { useAlreadyAdded } from "@/components/common/OnboardingWizard/use-already-added";
import type { DraftCellar } from "@/components/drafts/FinishOneSheet";
import { addedWords, draftCellarId } from "@/components/drafts/needs";
import { hitVerb } from "@/components/item/add-to-cellar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { ResolveOnboardingCandidateMutation, WhichOneQuery } from "../queries";
import { AskHead, whichOneSub } from "./AskHead";
import { useDuplicateChecked } from "./checked";
import {
  answerNone,
  type CandidateItem,
  type FiledCandidate,
  fileCandidate,
  type ResolveCandidate,
} from "./file-candidate";
import { readSoon, readsSoon } from "./read-soon";
import { keepCode } from "./unsaved";
import { useDraftCount } from "./use-draft-count";
import {
  candidateRows,
  candidateWord,
  type WhichOneRow,
} from "./which-one-rows";

export type WhichOneOptions = {
  /** The session whose read matched several catalogue items. */
  onboardingId: string;
  /** Shown now: the look-alikes load only while it is. */
  active: boolean;
  /**
   * Where the bottle goes: the camera title's cellar. Absent, the cellar
   * the session was aimed at; with neither, the item is picked with no
   * bottle filed.
   */
  cellarId?: string | null;
  /** That cellar's name, for `In Home Cellar already` on a single hit. */
  cellarName?: string;
  /**
   * R-1: where it could go. With them, `Add` on a draft with no cellar asks
   * first (`placing`); without them it is just picked, as `cellarId` says.
   */
  cellars?: readonly DraftCellar[];
  /** The photo as taken, when the page still has it. */
  photo?: string;
  /**
   * F-27: what the strip already says of the read (its kind, maker and
   * name), for the head while the server's read has none or is loading.
   */
  read?: { itemType?: ApiItemType; maker?: string; name?: string };
  /**
   * Added: the camera puts it on its strip. Absent, a toast says so, with
   * View to the item. `cellarId` is where it went: null for no cellar.
   */
  onAdded?: (filed: FiledCandidate, cellarId: string | null) => void;
  /** It was already finished somewhere else: nothing was added from here. */
  onFinished?: () => void;
  /** A cellar that refused the bottle: it isn't offered here again. */
  onCellarRefused?: (cellarId: string) => void;
  /**
   * None of these: the candidates are cleared and the draft is finished by
   * hand. Absent, the draft opens on the capture page (`/add?draft=`).
   */
  onNoneOfThese?: () => void | Promise<void>;
  /** Close the sheet or leave the inline ask. */
  close: () => void;
};

/**
 * MC-whichone (ADD-41, H5-3, PLC-78): the state and the two answers of
 * `Which one?`, shared by the phone's sheet (`WhichOneSheet`) and the
 * desktop dialog's inline ask (`WhichOneInline`, Add-desktop `add-which`).
 */
export function useWhichOne({
  onboardingId,
  active,
  cellarId,
  cellarName,
  cellars,
  photo,
  read,
  onAdded,
  onFinished,
  onCellarRefused,
  onNoneOfThese,
  close,
}: WhichOneOptions) {
  const navigate = useNavigate();
  // F-9 (FR-2): the words only when the check answered for this read.
  const ranked = useDuplicateChecked(onboardingId, active);
  const [{ data, fetching }, refetch] = useQuery({
    query: WhichOneQuery,
    variables: { onboardingId },
    pause: !active,
    requestPolicy: "cache-and-network",
  });
  const [, resolveCandidate] = useMutation(ResolveOnboardingCandidateMutation);
  const [, settleAdd] = useMutation(SettleAddMutation);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const client = useClient();
  const refresh = useBackgroundRefresh();
  const alreadyAdded = useAlreadyAdded();
  /** For what is asked before a bottle is filed: a hung read is let go. */
  const soon = useMemo(() => readsSoon(client), [client]);
  /** The look-alike whose `Add` is asking where. */
  const [placing, setPlacing] = useState<CandidateItem | null>(null);
  // The answer stands for a retry, whose bottles may be in there already.
  const placed = useRef<string | null | undefined>(undefined);

  // R-100: the cellars that refused it, so the next Add asks for another.
  const [refusedBy, setRefusedBy] = useState<ReadonlySet<string>>(new Set());
  const open = cellars?.filter(({ id }) => !refusedBy.has(id)) ?? [];

  const session = unwrapResult(data?.itemOnboarding, "ItemOnboarding");
  const onboarding = session.ok ? session.data : null;
  const aimed =
    cellarId === undefined ? (onboarding?.cellarId ?? null) : cellarId;
  const target =
    aimed !== null && refusedBy.has(aimed)
      ? null
      : draftCellarId({ cellarId: aimed }, open);
  const { count, setCount, sendNow, stop } = useDraftCount(
    onboardingId,
    onboarding?.quantity,
  );
  const rows = onboarding === null ? [] : candidateRows(onboarding, target);
  const candidates: CandidateItem[] = rows.map((row) => row.item);
  const single = rows.length === 1 ? rows[0] : undefined;
  const title =
    single?.inCellar === true && cellarName !== undefined
      ? `In ${cellarName} already`
      : single === undefined
        ? "Which one?"
        : "Is this it?";
  const shownPhoto = photo ?? onboarding?.imageUrl ?? undefined;
  const readKind = (onboarding?.itemType ?? read?.itemType) as
    ApiItemType | null | undefined;
  const readName = onboarding?.displayName || read?.name;
  const readMaker = onboarding?.displayMaker || read?.maker;
  const sub = whichOneSub({
    kind: readKind == null ? undefined : itemTypeLabel(readKind),
    maker: readMaker,
    name: readName,
  });
  // R-134: an imported row has no label, so nothing was read from one.
  const unread =
    onboarding !== null && shownPhoto === undefined
      ? { type: readKind, name: readMaker ? readName : undefined }
      : undefined;

  /** The look-alike picked here whose answer never came back. */
  const unheard = useRef<string | null>(null);
  const resolve: ResolveCandidate = async (variables) => {
    const answer = await resolveCandidate(variables);
    if (answer.data == null) unheard.current = variables.itemId;
    return answer;
  };

  /**
   * Where the draft's drink is, when the server says it was already finished
   * and not by this sheet's own pick, whose answer got lost. Else null.
   */
  const finishedElsewhere = async (
    item: CandidateItem | null,
  ): Promise<string | null> => {
    const now = await readDraftNow(soon, onboardingId);
    const closed = closedDraft(onboardingId, now);
    if (closed?.how === "deleted") throw new DraftClosedError(closed);
    if (closed?.how !== "finished") return null;
    const placed = await readFinishedDraft(soon, onboardingId).then(
      (found) => found.placed,
      () => undefined,
    );
    const ours =
      item !== null &&
      unheard.current === item.id &&
      (placed === undefined || placed.item.id === item.id);
    if (ours) return null;
    return placed === undefined
      ? `/add?draft=${onboardingId}`
      : finishedHref({
          type: placed.item.type,
          itemId: placed.item.id,
          cellarId: placed.cellarId,
          cellarItemId: placed.cellarItemId,
        });
  };

  /** VM-3: it was finished somewhere else: nothing is written, and View. */
  const sayFinished = (words: string, href: string) => {
    feedback("refuse");
    notify(words, {
      actionLabel: "View",
      undo: () => navigate.push(href),
    });
    onFinished?.();
    close();
  };

  /**
   * VM-4: whether `item` is still a look-alike of this draft, asked before a
   * bottle of it is filed. "answered": None of these was picked already,
   * somewhere else or here with its answer lost.
   */
  const stillAsked = async (
    item: CandidateItem,
  ): Promise<"asked" | "answered" | "gone"> => {
    const answer = await readSoon(client, WhichOneQuery, { onboardingId });
    const now = unwrapResult(answer.data?.itemOnboarding, "ItemOnboarding");
    if (!now.ok) throw new Error(addRefusedWords("TRANSPORT"));
    // Finished: by this page's own pick, whose answer got lost.
    if (["CONFIRMED", "MATCHED"].includes(now.data.status)) return "asked";
    const left = candidateRows(now.data, null);
    if (left.some((row) => row.item.id === item.id)) return "asked";
    return left.length === 0 && now.data.status === "NEEDS_DETAILS"
      ? "answered"
      : "gone";
  };

  /** None of these is the answer: the draft as it is now, to finish by hand. */
  const toDraft = async () => {
    if (onNoneOfThese !== undefined) await onNoneOfThese();
    else navigate.push(`/add?draft=${onboardingId}`);
    close();
  };

  const choose = async (item: CandidateItem) => {
    if (busy !== null || placing !== null || onboarding === null) return;
    if (count === null) return;
    sendNow();
    if (
      target === null &&
      cellars !== undefined &&
      placed.current === undefined
    ) {
      feedback("press");
      setPlacing(item);
      return;
    }
    await file(item, target ?? placed.current ?? null);
  };

  /** Where the look-alike goes, answered: null is no cellar. */
  const place = (into: string | null) => {
    if (placing === null) return;
    placed.current = into;
    setPlacing(null);
    void file(placing, into);
  };

  const file = async (item: CandidateItem, into: string | null) => {
    const asked = count ?? 1;
    setBusy(item.id);
    setProblem(null);
    try {
      const finished = await finishedElsewhere(item);
      if (finished !== null) {
        sayFinished(`${readName || item.name} was already finished`, finished);
        return;
      }
      const still = await stillAsked(item);
      if (still === "gone") {
        throw new Error(
          `${item.name} isn't one of the look-alikes any more. Nothing was added.`,
        );
      }
      if (still === "answered") {
        feedback("refuse");
        notify("None of these was already picked. Nothing was added.");
        await toDraft();
        return;
      }
      const filed = await fileCandidate({
        add: draftAdder(client, soon, onboardingId, item),
        resolve,
        onboardingId,
        cellarId: into,
        item,
        candidates,
        quantity: asked,
        watch: (input) => watchAdd(settleAdd, onboardingId, input),
      });
      void keepCode(client, { onboardingId, item });
      stop();
      refresh();
      feedback("success");
      // The answer first, then the close: a caller can tell a close that
      // answered from Finish later.
      if (onAdded !== undefined) onAdded(filed, into);
      else {
        const href = finishedHref({
          type: item.type,
          itemId: item.id,
          ...(into === null || filed.cellarItemId === undefined
            ? {}
            : { cellarId: into, cellarItemId: filed.cellarItemId }),
        });
        // An add that had landed before keeps its own number: say that one.
        const other = filed.count !== undefined && filed.count !== asked;
        const words = addedWords(item.name, into !== null, {
          itemType: item.type,
          quantity: other ? 1 : asked,
        });
        notify(other ? `${words} · ${filed.count} in all` : words, {
          actionLabel: "View",
          undo: () => navigate.push(href),
        });
      }
      close();
    } catch (caught) {
      const failure = await whyRefused(soon, onboardingId, caught, item.id);
      feedback("refuse");
      if (failure instanceof AlreadyAddedError) {
        alreadyAdded.say(failure);
        refetch({ requestPolicy: "network-only" });
        return;
      }
      // XA-3: another tab's pick closed it: this names its drink, and View.
      if (
        failure instanceof DraftClosedError &&
        failure.closed.how === "finished"
      ) {
        const href = await finishedElsewhere(null).catch(() => null);
        sayFinished(failure.message, href ?? `/add?draft=${onboardingId}`);
        return;
      }
      if (failure instanceof CellarRefused && cellars !== undefined) {
        if (into !== null) {
          setRefusedBy((now) => new Set(now).add(into));
          onCellarRefused?.(into);
        }
        placed.current = undefined;
      }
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
      const finished = await finishedElsewhere(null);
      if (finished !== null) {
        sayFinished(
          `${readName || "This draft"} was already finished`,
          finished,
        );
        return;
      }
      await answerNone({ resolve, onboardingId });
      feedback("press");
      await toDraft();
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

  const bottled =
    target !== null || (cellars !== undefined && placed.current !== null);
  return {
    title,
    sub,
    photo: shownPhoto,
    unread,
    problem,
    busy,
    rows,
    // H-86, R-106: how many each Add lands: the draft's count, in a cellar or
    // in the one Add will ask for.
    quantity: bottled ? count : 1,
    /** What is counted, when the read or a hit says. */
    type: readKind ?? rows[0]?.item.type,
    /** Whether there is a cellar for bottles, so a number to pick. */
    bottled,
    setCount,
    /** The one it is, and it is in that cellar already. */
    held: single?.inCellar === true ? single : undefined,
    // R-628: with no label read, the match is the person's own pick.
    ranked: ranked && onboarding?.confidence != null,
    loaded: onboarding !== null,
    fetching,
    loadError: "Couldn’t load the look-alikes.",
    retry: () => refetch({ requestPolicy: "network-only" }),
    choose,
    /** The cellars it can still go into. */
    cellars: open,
    placing: placing !== null,
    place,
    stopPlacing: () => setPlacing(null),
    none,
  };
}

export type WhichOneState = ReturnType<typeof useWhichOne>;

/**
 * The ask's body: my photo and the read, then the look-alikes ending in
 * `Add`, or `Add 6` once six are picked. `primaryFirst` (A82, Add-desktop `add-which`):
 * the best match's Add is the one teal primary; the others are outlined.
 */
export function WhichOneBody({
  state,
  primaryFirst = false,
  onPick,
}: {
  state: WhichOneState;
  primaryFirst?: boolean;
  /** The row is the button, and only names the drink (a bar). */
  onPick?: (row: WhichOneRow) => void;
}) {
  const {
    title,
    sub,
    photo,
    unread,
    problem,
    busy,
    rows,
    quantity,
    ranked,
    loaded,
    fetching,
  } = state;
  return (
    <div data-slot="which-one" className="flex flex-col gap-3 pb-2">
      <AskHead
        photo={photo}
        title={title}
        sub={sub}
        {...(unread === undefined
          ? { from: "Read from the label" }
          : { unread })}
      />
      {problem !== null && (
        <p role="alert" className="t-cap text-danger">
          {problem}
        </p>
      )}
      {!loaded ? (
        fetching ? (
          <Skeleton className="h-32 w-full rounded-lg" />
        ) : (
          <div className="flex flex-col items-start gap-2">
            <p role="alert" className="t-body text-ink-2">
              {state.loadError}
            </p>
            <Button variant="outline" onClick={state.retry}>
              Try again
            </Button>
          </div>
        )
      ) : rows.length === 0 ? (
        <p className="t-body text-ink-2">
          Nothing in the catalog looks like it any more. None of these finishes
          it by hand.
        </p>
      ) : (
        <ul
          aria-label="Look-alikes"
          className="flex flex-col overflow-hidden rounded-lg bg-card"
        >
          {rows.map((row, index) => {
            const verb = hitVerb(quantity);
            // Decisions G: one word on the first row, from the duplicate
            // check's order (none when it did not run: closeness is no claim).
            const word =
              index === 0 && ranked ? candidateWord(row.confidence) : null;
            const drawn = (
              <>
                <span
                  aria-hidden
                  className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-raised text-ink-2"
                >
                  {row.photo === undefined ? (
                    <TypeGlyph type={row.item.type} className="size-5" />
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
              </>
            );
            if (onPick !== undefined) {
              return (
                <li
                  key={row.item.id}
                  className={cn(index > 0 && "border-rule border-t")}
                >
                  <button
                    type="button"
                    aria-label={`${row.item.name}${row.meta === "" ? "" : `, ${row.meta}`}${word === null ? "" : `, ${word.toLowerCase()}`}`}
                    disabled={busy !== null}
                    onClick={() => {
                      feedback("press");
                      onPick(row);
                    }}
                    className="flex min-h-14 w-full items-center gap-3 py-2 pr-2 pl-3 text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-act-ink active:bg-accent"
                  >
                    {drawn}
                    <ChevronRight
                      aria-hidden
                      className="size-5 shrink-0 text-ink-2"
                    />
                  </button>
                </li>
              );
            }
            return (
              <li
                key={row.item.id}
                className={cn(
                  "flex min-h-14 items-center gap-3 py-2 pr-2 pl-3",
                  index > 0 && "border-rule border-t",
                )}
              >
                {drawn}
                <Button
                  variant={primaryFirst && index === 0 ? "default" : "outline"}
                  disabled={quantity === null}
                  aria-busy={busy === row.item.id || undefined}
                  aria-label={`${verb}, ${row.item.name}${word === null ? "" : `, ${word.toLowerCase()}`}`}
                  onClick={() => void state.choose(row.item)}
                  className="relative h-11 shrink-0 px-3.5"
                >
                  <span className={cn(busy === row.item.id && "invisible")}>
                    {verb}
                  </span>
                  {busy === row.item.id && (
                    <Spinner
                      aria-hidden
                      className="absolute inset-0 m-auto size-4"
                    />
                  )}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
