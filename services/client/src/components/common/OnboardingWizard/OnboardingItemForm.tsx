"use client";

import {
  Fragment,
  type MouseEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import {
  type FieldPath,
  type SubmitHandler,
  useForm,
  useWatch,
} from "react-hook-form";
import { useClient } from "urql";
import {
  AIDraftField,
  type DraftConfidence,
} from "@/components/app/AIDraftField";
import { CountRow } from "@/components/app/CountRow";
import { Info } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { afterHistorySettles } from "@/components/app/overlays/layers";
import { BrandPicker } from "@/components/brand/BrandPicker";
import { ResolveOnboardingCandidateMutation } from "@/components/capture/queries";
import type { IsThisRead } from "@/components/capture/which-one/is-this";
import {
  sayUnsaved,
  type TypedDetails,
} from "@/components/capture/which-one/unsaved";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { goesAlong } from "@/components/drafts/needs";
import { ConfirmNeedsDetailsDraftMutation } from "@/components/drafts/queries";
import { addCountWords, unitNoun } from "@/components/item/add-to-cellar";
import { requiredSummary } from "@/components/item/form-errors";
import type { ItemFormValues } from "@/components/item/ItemForm";
import { ItemFormField } from "@/components/item/ItemFormField";
import { PRODUCER_TITLE } from "@/components/item/item-page-model";
import {
  entryPath,
  formLayout,
  toCheckLabel,
} from "@/components/item/itemFormLayout";
import { itemProblems } from "@/components/item-api/itemFormRules";
import { mistypedBarcode } from "@/components/search/search-navigation";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { SIGNED_OUT_MESSAGE, signInAgain } from "@/lib/api/result";
import { useKeptDraft } from "@/lib/drafts/use-kept-draft";
import { feedback } from "@/lib/feedback";
import {
  draftedPaths,
  flattenFormValues,
  isDrafted,
} from "@/lib/forms/ai-draft";
import { dur } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { addTypedBottles, createOnboardedItem } from "./actors/createItem";
import type { ClosedDraft } from "./actors/types";
import {
  type ExistingItem,
  type OnboardingDefaults,
  saveBlocker,
  skippedNotes,
} from "./adapter";
import { sayTyping } from "./address-barcode";
import {
  type CatalogCandidate,
  readVintage,
  sameVintage,
} from "./catalog-match";
import type { AddedToCellar } from "./draft-batch";
import {
  AlreadyAddedError,
  BarcodeUnsaved,
  CellarRefused,
  DraftClosedError,
  type Looked,
  throwIfClosed,
} from "./draft-bottles";
import {
  asksVintage,
  confirmedFieldsFrom,
  differsFrom,
  draftInputFrom,
  isDuplicateOfDeclined,
  openFloorPaths,
  saveOnboardingDraft,
} from "./draft-save";
import { guessedLineOf } from "./guessed-line";
import type { Adding, AddOutcome } from "./left-add";
import { SaveDraftMutation } from "./queries";
import { TypeAheadRow } from "./TypeAheadRow";
import { type TypedAct, TypedMatchSheet } from "./TypedMatchSheet";
import { findTyped } from "./typed-match";
import type { ChosenDraft } from "./undo-file";
import { useAlreadyAdded } from "./use-already-added";
import { useDraftWrite } from "./useDraftWrite";

const NO_IDS: readonly string[] = [];

/** What the page does with a half-filled form before it leaves it. */
/** C10: what the form says the drink is, once it holds enough to say so. */
export type HeldDrink = Pick<OnboardingDefaults, "values" | "brandName"> & {
  details: Pick<
    ReturnType<typeof draftInputFrom>,
    "fields" | "confirmedFields" | "vintageAnswer"
  >;
};

const nameKey = (name: string): string => name.trim().toLowerCase();

export type HalfTyped = {
  /** The session it fills in. */
  id: string;
  /** The person changed something that is saved nowhere yet. */
  typed: boolean;
  /**
   * Saves it to To finish; false when it wasn't, and the form said why.
   * "closed": the draft ended somewhere else, and the page says so (VH-4).
   */
  keep: () => Promise<boolean | "closed">;
  /** R-105: that failed because the session ended; what was typed stays. */
  signedOut: () => boolean;
  /** Left without it: what this tab kept of it goes. */
  forget: () => void;
  /** The Barcode field, once it isn't what the form opened with. */
  code: () => string | undefined;
  /** What was typed or changed here, by form path. */
  details: () => TypedDetails;
  /** VH-1: what it holds now, for the Undo of an add made from it. */
  chosen: () => ChosenDraft;
  /**
   * n-drafts-client-4: the draft changed elsewhere. Each field the person
   * didn't touch, and the count, takes what it holds now. VN-1: answers
   * whether anything differs from what was here, and then says so.
   */
  follow: (now: {
    defaults: OnboardingDefaults;
    quantity?: number;
    /** The defaults are another kind's, and the form keeps its own. */
    otherKind: boolean;
    /** The kind the form takes with it, when that changed there. */
    newKind?: ApiItemType;
    /** Its kind or its cellar changed. */
    moved: boolean;
    /** R-423: the form only comes back to its own draft: nothing is said. */
    own?: boolean;
  }) => boolean;
  /** R-423: what it holds is what was last sent to be saved. */
  asSent: () => boolean;
  /** R-423: an untouched form again. */
  clear: () => void;
  /** It is being added or saved. */
  busy: boolean;
  /** An add from here went through, or lost its answer. */
  ours: () => boolean;
};

type KeptBottle = {
  over: string;
  /** R-423: the session it was typed in, which may be a draft by now. */
  onboardingId?: string;
  /** All of it was sent to be saved. */
  sent?: boolean;
  type: ApiItemType;
  fields: Readonly<Record<string, string>>;
  /** The barcode field, as typed. */
  typedCode: string;
  quantity: number;
  touched: readonly string[];
  /** The cellar the person picked for it (null: none); absent, they didn't. */
  cellarId?: string | null;
};

const isText = (value: unknown): value is string => typeof value === "string";

/** R-423: a form's text as one string, whatever order its fields came in. */
const holdingOf = (
  type: ApiItemType,
  fields: Readonly<Record<string, string>>,
  quantity: number,
): string =>
  JSON.stringify([
    type,
    quantity,
    Object.entries(fields)
      .filter(([, value]) => value.trim() !== "")
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  ]);

/** Stored text, read back as a bottle; null when it isn't one. */
const readKeptBottle = (kept: unknown): KeptBottle | null => {
  const bottle = (kept ?? {}) as Partial<Record<keyof KeptBottle, unknown>>;
  if (
    !isText(bottle.over) ||
    !isText(bottle.type) ||
    !isText(bottle.typedCode) ||
    typeof bottle.quantity !== "number" ||
    !Array.isArray(bottle.touched) ||
    typeof bottle.fields !== "object" ||
    bottle.fields === null
  ) {
    return null;
  }
  return {
    over: bottle.over,
    type: bottle.type as ApiItemType,
    typedCode: bottle.typedCode,
    quantity: bottle.quantity,
    touched: bottle.touched.filter(isText),
    ...(isText(bottle.onboardingId)
      ? { onboardingId: bottle.onboardingId }
      : {}),
    sent: bottle.sent === true,
    ...(isText(bottle.cellarId) || bottle.cellarId === null
      ? { cellarId: bottle.cellarId }
      : {}),
    fields: Object.fromEntries(
      Object.entries(bottle.fields).filter(([, value]) => isText(value)),
    ),
  };
};

type OnboardingItemFormProps = {
  type: ApiItemType;
  /**
   * ITEM-1: the kind the server's session holds. When the person has picked
   * another, the draft is saved in theirs before the confirm, which creates
   * the item in the session's kind.
   */
  sessionItemType?: ApiItemType;
  /** R-33: change the kind, while it is the person's to pick. */
  onKind?: (type: ApiItemType) => void;
  /** R-456: an Add is on its way, or (null) is over. */
  onAdding?: (adding: Adding | null) => void;
  /** START-1: what leaving now would lose, and how to keep it. */
  halfTypedRef?: Ref<HalfTyped>;
  itemOnboardingId: string;
  /**
   * V1-4: starts this form's session when the server has none yet (it was
   * opened offline), before the first save. Throws, in words, when it can't.
   */
  openSession?: () => Promise<void>;
  /**
   * L7: which drink this is, for what a reload brings back: a draft's or a
   * read photo's own id, else a typed one's ("new", with its scanned code).
   */
  keptAs: string;
  /** H-47: with no cellar, what is added goes on Want to try. */
  want?: boolean;
  defaultValues: OnboardingDefaults;
  /**
   * X05: a later read (the optional back label) to fill in. Applied once per
   * `id`, and only to fields the person has not made their own: an empty
   * field, or one still holding the earlier read's value. What they typed is
   * never overwritten (E2c).
   */
  refill?: { id: string; defaults: OnboardingDefaults };
  /** The code the session was opened with — the scanner's, if it saw one. */
  sessionBarcode?: string;
  /**
   * `filed`: the bottles that went in with it, when it goes in a cellar. Only
   * then can the drink's id be missing: it couldn't be read.
   */
  onCreated: (
    createdId: string | undefined,
    name: string,
    filed?: AddedToCellar,
  ) => void;
  /** R-47: the cellar takes no bottle of theirs, and another can be picked. */
  onCellarRefused?: () => void;
  /** Where the bottle is aimed: `saveDraft`'s cellar (null: just the catalog). */
  cellarId?: string | null;
  /** VH-11: with no cellar, the person chose that. */
  noCellar?: boolean;
  /** n-drafts-client-2: `cellarId` is the person's own pick. */
  cellarPicked?: boolean;
  /** The cellar a kept draft was picked for, put back with its text. */
  onKeptCellar?: (cellarId: string | null) => void;
  /**
   * R-423: what comes back was typed in this session: it goes on with it, so
   * a draft it became is not added a second time. Null: with a new one.
   */
  onGoOn?: (onboardingId: string | null) => void;
  /** R-423: a save is on its way, whose answer this page may not see. */
  onSaving?: () => void;
  /** VN-1: reads the draft again before it is added or kept. */
  lookAgain?: () => Promise<Looked>;
  /** A look-alike's Add is reading it again. */
  checking?: boolean;
  /** VE-9: the draft was finished or deleted elsewhere: it has no form. */
  onClosed?: (closed: ClosedDraft) => void;
  /** H-77: how many go in, and how many a draft kept for later is for. */
  quantity: number;
  onQuantity: (quantity: number) => void;
  /** An account's draft opened again, not one this visit started. */
  resumed?: boolean;
  /** Check in, over the count row: its sheet, and nothing added. Saved. */
  onCheckIn?: (held: HeldDrink) => void;
  /** At a place Check in is the solid one. */
  checkInLeads?: boolean;
  /** "Finish later" saved the draft (MC-drafts). */
  onSavedForLater?: (status: string) => void;
  /**
   * DECISIONS 34 (2): the match the person declined ("Not this"). Typing its
   * name and maker again warns; "Add that one instead" files it.
   */
  declinedMatch?: { name: string; brandName?: string; summary?: string };
  onUseDeclined?: () => void;
  /**
   * F-60 (board add-bottle-17): the catalog item the typed name points at,
   * offered under Name with "Add". Without it, no row.
   */
  onUseTypedMatch?: (match: ExistingItem) => void;
  /** LB29: a check-in of that item, where the form offers one of its own. */
  onCheckInTypedMatch?: (match: CatalogCandidate) => void;
  /** The bottle goes into a cellar (the row says "Add", else "Use"). */
  inCellar?: boolean;
  /** Items the person declined: the row never offers them again. */
  declinedItemIds?: readonly string[];
};

/**
 * Which of `next`'s values a refill writes: those whose field is empty or
 * still holds the earlier draft. Pure, so the rule is tested on its own.
 */
export const refillWrites = (
  baseline: Readonly<Record<string, string>>,
  current: Readonly<Record<string, string>>,
  next: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> => {
  const writes: Record<string, string> = {};
  for (const [path, value] of Object.entries(next)) {
    if (value.trim() === "") continue;
    const now = current[path] ?? "";
    const untouched =
      now.trim() === "" || isDrafted(baseline[path] ?? null, now);
    if (untouched && now.trim() !== value.trim()) writes[path] = value;
  }
  return writes;
};

/** WM-3: a detail of `was` that `now` has no such thing as. */
const lostTo = (was: ApiItemType, now: ApiItemType, path: string): boolean =>
  path.startsWith("attributes.") &&
  !goesAlong(was, now, path.slice("attributes.".length));

/**
 * The six `82450ad1:src/components/{type}/{T}Form.tsx` in **create** mode —
 * what the onboarding wizard's `form` step rendered. Same column capped at the
 * `sm` breakpoint (600 px), the same fields in the same order through the shared
 * `ItemFormField` (`item/itemFormLayout.ts`), `BrandPicker` after the
 * description as before, a Barcode field last, "Add", and the same
 * "Something went wrong please try again..." root error.
 *
 * The save is `addTypedBottles`, or `createOnboardedItem` with no cellar, and a column the database requires is checked first so the
 * message names it instead of the outbox swallowing it.
 */
export const OnboardingItemForm = ({
  type,
  sessionItemType = type,
  onKind,
  onAdding,
  halfTypedRef,
  itemOnboardingId,
  openSession,
  keptAs,
  want = false,
  defaultValues,
  refill,
  sessionBarcode,
  onCreated,
  onCellarRefused,
  cellarId = null,
  noCellar = false,
  cellarPicked = false,
  onKeptCellar,
  onGoOn,
  onSaving,
  lookAgain,
  checking = false,
  onClosed,
  onSavedForLater,
  declinedMatch,
  onUseDeclined,
  onUseTypedMatch,
  onCheckInTypedMatch,
  inCellar = false,
  quantity,
  resumed = false,
  onCheckIn,
  checkInLeads = false,
  onQuantity,
  declinedItemIds = NO_IDS,
}: OnboardingItemFormProps) => {
  const client = useClient();
  const alreadyAdded = useAlreadyAdded();
  const executeSaveDraft = useDraftWrite(SaveDraftMutation);
  const confirmDraft = useDraftWrite(ConfirmNeedsDetailsDraftMutation);
  const resolveCandidate = useDraftWrite(ResolveOnboardingCandidateMutation);
  // DECISIONS 34 (3): a beer is never asked for a vintage.
  const layout = formLayout(type, "create").filter(
    (entry) => entry.kind !== "attribute" || asksVintage(type, entry.field.key),
  );
  const [brandName, setBrandName] = useState(defaultValues.brandName);
  const [barcode, setBarcode] = useState(sessionBarcode ?? "");
  const barcodeId = useId();
  const barcodeRef = useRef<HTMLInputElement>(null);
  /** The number Add refused, said under the field until it changes (R-243). */
  const [badBarcode, setBadBarcode] = useState<string | null>(null);
  const toBarcode = useRef(false);
  const submitting = useRef(false);

  const {
    control,
    handleSubmit,
    getValues,
    setValue,
    setError,
    clearErrors,
    formState: { isSubmitting, errors },
  } = useForm<ItemFormValues>({ defaultValues: defaultValues.values });

  // What the reads drafted so far — the first read, plus whatever a refill
  // wrote — and how sure each was (X05). The marks diff against this.
  const [baseline, setBaseline] = useState<Record<string, string>>(() => ({
    ...flattenFormValues(defaultValues.values),
    brandName: defaultValues.brandName,
  }));
  const [confidences, setConfidences] = useState<
    Readonly<Record<string, DraftConfidence>>
  >(defaultValues.confidences);
  const [notFilledFrom, setNotFilledFrom] = useState(defaultValues.skipped);

  // CAPTURE-27: what a resumed draft's person already settled starts so.
  const settled = defaultValues.settled ?? NO_IDS;
  const [touched, setTouched] = useState<ReadonlySet<string>>(
    () => new Set(settled),
  );

  const appliedRefill = useRef<string | null>(null);
  useEffect(() => {
    if (refill === undefined || appliedRefill.current === refill.id) return;
    appliedRefill.current = refill.id;
    const next = {
      ...flattenFormValues(refill.defaults.values),
      brandName: refill.defaults.brandName,
    };
    const now = {
      ...flattenFormValues(getValues()),
      brandName,
    };
    // R-280: what the person settled is theirs, though a label named it first.
    const unsettled = Object.fromEntries(
      Object.entries(baseline).filter(([path]) => !touched.has(path)),
    );
    const writes = refillWrites(unsettled, now, next);
    for (const [path, value] of Object.entries(writes)) {
      if (path === "brandName") setBrandName(value);
      else setValue(path as FieldPath<ItemFormValues>, value);
    }
    setBaseline((before) => ({ ...before, ...writes }));
    setConfidences((before) => {
      const merged: Record<string, DraftConfidence> = { ...before };
      for (const path of Object.keys(writes)) {
        const level = refill.defaults.confidences[path];
        if (level === undefined) delete merged[path];
        else merged[path] = level;
      }
      return merged;
    });
    setNotFilledFrom(refill.defaults.skipped);
  }, [refill, baseline, touched, brandName, getValues, setValue]);

  // N19: a field is marked "From label" while it still holds what was read.
  const current = useWatch({ control });
  const drafted = draftedPaths(baseline, flattenFormValues(current));
  const notFilled = skippedNotes(type, notFilledFrom);

  // DECISIONS 34: a guess counts only once the person touches it — types in
  // it, taps one of its chips, or says "Looks right" to them all.
  // A field the read was sure of is shown settled (the board's plain rows);
  // every other filled field is a guess to check.
  const guessed: ReadonlySet<string> = new Set(
    Object.entries(baseline)
      .filter(
        ([path, value]) => value.trim() !== "" && confidences[path] !== "sure",
      )
      .map(([path]) => path),
  );
  const touch = (path: string) =>
    setTouched((before) =>
      before.has(path) ? before : new Set([...Array.from(before), path]),
    );
  const touchOn = (path: string) => ({
    onChangeCapture: () => touch(path),
    onClickCapture: (event: MouseEvent<HTMLDivElement>) => {
      if ((event.target as Element).closest("button") !== null) touch(path);
    },
  });
  const toCheck = Array.from(guessed).filter((path) => !touched.has(path));
  const flat: Readonly<Record<string, string>> = {
    ...flattenFormValues(current),
    brandName,
  };
  /** R-557: what the read didn't say, typed now or before the draft was kept. */
  const typedOver = Object.keys(flat).filter((path) => {
    const value = (flat[path] ?? "").trim();
    return (
      value !== "" &&
      (value !== (baseline[path] ?? "").trim() || settled.includes(path))
    );
  });
  const openFloor = openFloorPaths(layout, flat, guessed, touched);
  const formRef = useRef<HTMLFormElement>(null);
  const jumpToOpen = () => {
    feedback("refuse");
    const path = openFloor[0] ?? toCheck[0];
    if (path === undefined) return;
    const target = formRef.current?.querySelector<HTMLElement>(
      `[data-path="${path}"]`,
    );
    target?.scrollIntoView({ block: "center", behavior: "smooth" });
    target?.querySelector<HTMLElement>("input, textarea, button")?.focus();
  };

  // DECISIONS 34 (2): the declined match typed again.
  const duplicate = isDuplicateOfDeclined(
    declinedMatch,
    flat.name ?? "",
    brandName,
  );
  const [differing, setDiffering] = useState<Record<string, string> | null>(
    null,
  );
  const differs = differing !== null && differsFrom(differing, flat);

  // The kind the server's session holds, once a save here has moved it.
  const sessionType = useRef(sessionItemType);
  useEffect(() => {
    sessionType.current = sessionItemType;
  }, [sessionItemType]);
  // LB29: what "Is this it?" was answered "Not this" to, by id and name.
  const [turnedDown, setTurnedDown] = useState<
    readonly { readonly id: string; readonly name: string }[]
  >([]);
  const held = () => ({
    type,
    onboardingId: itemOnboardingId,
    cellarId,
    noCellar,
    values: getValues(),
    brandName,
    guessed,
    touched,
    typed: typedOver,
    quantity,
    // R-468: said of a drink of this name; another name is another drink's.
    noneOfThese:
      declinedItemIds.length > 0 ||
      turnedDown.some(({ name }) => name === nameKey(getValues().name)),
  });
  /** R-423: what was last sent to be saved, its answer seen or not. */
  const holding = holdingOf(type, flat, quantity);
  const [sent, setSent] = useState<string | null>(null);
  const saving = () => {
    // Kept before the save goes: the page may be gone before its answer.
    flushSync(() => setSent(holding));
    onSaving?.();
  };
  const saveDraft = async () => {
    await openSession?.();
    saving();
    const saved = await saveOnboardingDraft({
      save: (variables) => executeSaveDraft(variables),
      onConflict: () => throwIfClosed(client, itemOnboardingId),
      ...held(),
    });
    sessionType.current = type;
    return saved;
  };

  /** Says each value the item can't hold on its field; false when any. */
  const holds = (): boolean => {
    clearErrors();
    const problems = itemProblems(
      type,
      getValues(),
      Object.fromEntries(
        layout.map((entry) => [entryPath(entry), entry.label]),
      ),
    );
    problems.forEach(({ path, message }, index) => {
      setError(path, { type: "custom", message }, { shouldFocus: index === 0 });
    });
    if (problems.length > 0) feedback("refuse");
    return problems.length === 0;
  };

  const [savingLater, setSavingLater] = useState(false);
  /** The count row's number box is empty: the add waits for one. */
  const [noNumber, setNoNumber] = useState(false);
  const [typingIn, setTypingIn] = useState<"in" | "left">();
  const inField = typingIn !== undefined;
  // R-608: a tap leaves the field before it lands, so what stepped aside for
  // the keyboard stays aside until it has.
  useEffect(() => {
    if (typingIn !== "left") return;
    const landed = setTimeout(() => setTypingIn(undefined), dur.medium * 1000);
    return () => clearTimeout(landed);
  }, [typingIn]);
  const signedOut = useRef(false);
  /** VE-9, VH-4: it ended elsewhere: its own screen says so, not the form. */
  const leaveClosed = (cause: unknown): boolean => {
    if (!(cause instanceof DraftClosedError) || onClosed === undefined) {
      return false;
    }
    sayTyping(false);
    forget();
    onClosed(cause.closed);
    return true;
  };
  /**
   * The draft's status once kept, or null when it wasn't (and it says so).
   * `leaving`: the page goes as soon as it is.
   */
  const keepDraft = async (
    leaving = false,
  ): Promise<string | null | "closed"> => {
    if (!holds()) return null;
    setSavingLater(true);
    signedOut.current = false;
    if (!resumed) sayTyping(true, { leaving });
    try {
      const { status } = await saveDraft();
      sayTyping(false, { leaving });
      forget();
      return status;
    } catch (cause) {
      feedback("refuse");
      if (leaveClosed(cause)) return "closed";
      const message =
        cause instanceof Error ? cause.message : "The draft wasn't saved.";
      signedOut.current = message === SIGNED_OUT_MESSAGE;
      if (!signedOut.current) sayTyping(false, { leaving });
      notify(message, { tone: "error", ...signInAgain(message) });
      return null;
    } finally {
      setSavingLater(false);
    }
  };
  // VN-1: the draft was changed somewhere else, and the form followed it.
  const [elsewhere, setElsewhere] = useState(false);
  /**
   * VN-1: one more look before anything is added or kept. A draft finished
   * elsewhere goes on: the add or the save finds out, and it knows a confirm
   * of its own whose answer was lost.
   */
  const look = async (): Promise<"go" | "changed" | "closed"> => {
    let found: Looked = "same";
    try {
      found = (await lookAgain?.()) ?? "same";
    } catch {
      // A look that broke says nothing of the draft: the tap goes on.
    }
    if (found === "same") return "go";
    if (found === "changed") return "changed";
    // R-280: with a back label read, the add goes to another session, which
    // would not find out.
    return (found.how === "deleted" ||
      found.onboardingId !== itemOnboardingId) &&
      leaveClosed(new DraftClosedError(found))
      ? "closed"
      : "go";
  };
  const finishLater = async () => {
    // First, while the field it names can still take the focus.
    if (!holds()) return;
    setSavingLater(true);
    try {
      const looked = await look();
      if (looked !== "go") {
        feedback("refuse");
        return;
      }
      const status = await keepDraft();
      if (status === null || status === "closed") return;
      feedback("success");
      onSavedForLater?.(status);
    } finally {
      // R-247: however it ended, or the form stays disabled for good.
      setSavingLater(false);
    }
  };

  // START-1: what the person changed since the form opened.
  const opened = useRef({
    ...flattenFormValues(defaultValues.values),
    brandName: defaultValues.brandName,
  } as Readonly<Record<string, string>>);
  const openedQuantity = useRef(quantity);
  const halfTyped =
    quantity !== openedQuantity.current ||
    barcode.trim() !== (sessionBarcode ?? "").trim() ||
    Object.entries(flat).some(
      ([path, value]) =>
        value.trim() !== (opened.current[path] ?? "").trim() &&
        value.trim() !== (baseline[path] ?? "").trim(),
    );
  // WM-3: another kind keeps only the details it has too, as on To finish.
  const detailsOf = useRef(type);
  /** R-281: the new kind's own details, when it was changed elsewhere. */
  const arrived = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const was = detailsOf.current;
    detailsOf.current = type;
    if (was === type) return;
    const theirs = arrived.current;
    arrived.current = new Set();
    const dropped = (path: string) =>
      !theirs.has(path) && lostTo(was, type, path);
    for (const path of Object.keys(flattenFormValues(getValues()))) {
      if (dropped(path)) setValue(path as FieldPath<ItemFormValues>, "");
    }
    setTouched(
      (before) => new Set(Array.from(before).filter((path) => !dropped(path))),
    );
    // Nor is one left to check: the "Guessed" line would still name it.
    const kept = <T,>(before: Readonly<Record<string, T>>) =>
      Object.fromEntries(
        Object.entries(before).filter(([path]) => !dropped(path)),
      );
    setBaseline(kept);
    setConfidences(kept);
  }, [type, getValues, setValue]);
  // L7: a reload opens the form on what was typed. `over` is what it was
  // typed over: a draft saved since, or read differently, opens as it is.
  const blank = useRef({
    fields: opened.current,
    quantity: openedQuantity.current,
  });
  /** R-423: back on the session it was typed in, whatever that is by now. */
  const [wentOn, setWentOn] = useState(false);
  const over = JSON.stringify(
    wentOn
      ? [blank.current.fields, blank.current.quantity]
      : [opened.current, openedQuantity.current],
  );
  const asSent = holding === sent || (wentOn && !halfTyped);
  const { restored, forget } = useKeptDraft(
    `add:${keptAs}`,
    halfTyped || wentOn
      ? ({
          over,
          ...(resumed ? {} : { onboardingId: itemOnboardingId, sent: asSent }),
          type,
          fields: flat,
          typedCode: barcode,
          quantity,
          touched: Array.from(touched),
          ...(cellarPicked ? { cellarId } : {}),
        } satisfies KeptBottle)
      : null,
    (kept) => {
      const bottle = readKeptBottle(kept);
      if (kept !== null && bottle?.over !== over) return false;
      if (!resumed && bottle?.onboardingId !== undefined) {
        setWentOn(true);
        if (bottle.sent === true) {
          setSent(holdingOf(bottle.type, bottle.fields, bottle.quantity));
        }
        onGoOn?.(bottle.onboardingId);
      } else if (kept === null && (wentOn || sent !== null)) {
        // Somebody else's form: not the last person's draft.
        setWentOn(false);
        setSent(null);
        onGoOn?.(null);
      }
      const fields = bottle?.fields ?? opened.current;
      // R-33: the kind it was typed as comes back too, with that kind's
      // details, which this form's layout doesn't have yet.
      const typedAs =
        bottle !== null && bottle.type !== type && onKind !== undefined
          ? bottle.type
          : null;
      if (typedAs !== null) {
        onKind?.(typedAs);
        // Its details come with it, just below.
        detailsOf.current = typedAs;
        for (const [path, value] of Object.entries(fields)) {
          if (path === "brandName") continue;
          setValue(path as FieldPath<ItemFormValues>, value);
        }
      }
      for (const entry of typedAs === null ? layout : []) {
        const path = entryPath(entry);
        // Another kind has other details; the name and the rest carry over.
        if (
          entry.kind === "attribute" &&
          bottle !== null &&
          bottle.type !== type
        ) {
          continue;
        }
        setValue(path as FieldPath<ItemFormValues>, fields[path] ?? "");
      }
      setBrandName(fields.brandName ?? "");
      setBarcode(bottle?.typedCode ?? sessionBarcode ?? "");
      setTouched(new Set(bottle?.touched ?? settled));
      const count = bottle?.quantity ?? openedQuantity.current;
      if (count !== quantity) onQuantity(count);
      if (bottle?.cellarId !== undefined && !cellarPicked) {
        onKeptCellar?.(bottle.cellarId);
      }
      return bottle !== null;
    },
    formRef,
  );
  const follow: HalfTyped["follow"] = ({
    defaults,
    quantity: count,
    otherKind,
    newKind,
    moved,
    own = false,
  }) => {
    // Nothing was typed since it was sent, so what it holds now is newer.
    if (own && asSent) {
      opened.current = { ...opened.current, ...flat };
      openedQuantity.current = quantity;
    }
    const next: Record<string, string> = {
      ...flattenFormValues(defaults.values),
      brandName: defaults.brandName,
    };
    // R-248: an answer with nothing in it (a refused read) empties no field.
    const saysNothing = Object.values(next).every((value) => !value.trim());
    const paths = Array.from(
      new Set([...Object.keys(next), ...Object.keys(opened.current)]),
    ).filter(
      (path) => !saysNothing && (!otherKind || !path.startsWith("attributes.")),
    );
    const said = (from: Readonly<Record<string, string>>, path: string) =>
      (from[path] ?? "").trim();
    // R-281: what was typed for the old kind doesn't stand over these.
    const theirs = new Set(
      newKind === undefined
        ? []
        : paths.filter(
            (path) => said(next, path) !== "" && lostTo(type, newKind, path),
          ),
    );
    arrived.current = theirs;
    const followed = paths.filter(
      (path) =>
        (theirs.has(path) || said(flat, path) === said(opened.current, path)) &&
        said(flat, path) !== said(next, path),
    );
    const changed =
      moved ||
      paths.some(
        (path) =>
          said(next, path) !== said(opened.current, path) &&
          said(next, path) !== said(flat, path),
      ) ||
      (count !== undefined &&
        count !== openedQuantity.current &&
        count !== quantity);
    if (changed && !own) setElsewhere(true);
    const writes: Record<string, string> = {};
    for (const path of followed) {
      const value = next[path] ?? "";
      writes[path] = value;
      if (path === "brandName") setBrandName(value);
      else setValue(path as FieldPath<ItemFormValues>, value);
    }
    opened.current = {
      ...opened.current,
      ...Object.fromEntries(paths.map((path) => [path, next[path] ?? ""])),
    };
    setBaseline((before) => ({ ...before, ...writes }));
    setConfidences((before) => {
      const merged: Record<string, DraftConfidence> = { ...before };
      for (const path of followed) {
        const level = defaults.confidences[path];
        if (level === undefined) delete merged[path];
        else merged[path] = level;
      }
      return merged;
    });
    const nowSettled = (defaults.settled ?? NO_IDS).filter(
      (path) => theirs.has(path) || followed.includes(path),
    );
    setTouched(
      (before) =>
        new Set([
          ...Array.from(before).filter((path) => !theirs.has(path)),
          ...nowSettled,
        ]),
    );
    if (count === undefined) return changed;
    if (quantity === openedQuantity.current) onQuantity(count);
    openedQuantity.current = count;
    return changed;
  };
  // Following re-renders the form; what is kept is what it holds then.
  const latestKeep = useRef(keepDraft);
  latestKeep.current = keepDraft;
  // VE-9: a confirm from here that went through or lost its answer.
  const finish = useRef({ ours: false });
  const busy = isSubmitting || savingLater || checking;
  const typedDetails = (): TypedDetails =>
    Object.fromEntries(
      Object.entries(flat).filter(
        ([path, value]) =>
          touched.has(path) || value.trim() !== (baseline[path] ?? "").trim(),
      ),
    );
  useImperativeHandle(halfTypedRef, () => ({
    id: itemOnboardingId,
    typed: halfTyped,
    keep: async () => {
      if ((await look()) === "closed") return "closed";
      const status = await latestKeep.current(true);
      return status === "closed" ? status : status !== null;
    },
    signedOut: () => signedOut.current,
    forget,
    code: () =>
      barcode.trim() === (sessionBarcode ?? "").trim()
        ? undefined
        : barcode.trim(),
    details: typedDetails,
    chosen: () => ({ input: draftInputFrom(held()), typed: halfTyped }),
    follow,
    asSent: () => asSent,
    clear: () => {
      const { fields, quantity: count } = blank.current;
      opened.current = fields;
      openedQuantity.current = count;
      for (const entry of layout) {
        const path = entryPath(entry);
        setValue(path as FieldPath<ItemFormValues>, fields[path] ?? "");
      }
      setBrandName(fields.brandName ?? "");
      setBarcode(sessionBarcode ?? "");
      setTouched(new Set(settled));
      setBaseline(fields);
      setElsewhere(false);
      setSent(null);
      setWentOn(false);
      clearErrors();
      onQuantity(count);
      forget();
    },
    busy,
    ours: () => finish.current.ours,
  }));

  /** Whether it can be finished as it stands; says why when it can't. */
  const ready = async (values: ItemFormValues): Promise<boolean> => {
    if (openFloor.length > 0) {
      jumpToOpen();
      return false;
    }
    const blocker = saveBlocker(type, values);
    if (blocker !== null) {
      setError("root", { type: "custom", message: blocker });
      return false;
    }
    if (!holds()) return false;
    // R-243: what this drink came with is saved already; one typed here isn't.
    if (
      barcode.trim() !== (sessionBarcode ?? "").trim() &&
      mistypedBarcode(barcode)
    ) {
      feedback("refuse");
      setBadBarcode(barcode);
      toBarcode.current = true;
      return false;
    }
    const looked = await look();
    if (looked !== "go") {
      feedback("refuse");
      return false;
    }
    return true;
  };

  // LB29: before a second drink of a name the catalog has once, "Is this it?".
  const [asked, setAsked] = useState<{
    match: CatalogCandidate;
    act: TypedAct;
    read: IsThisRead;
    another: boolean;
  } | null>(null);
  const notIt = useMemo(
    () => [...declinedItemIds, ...turnedDown.map(({ id }) => id)],
    [declinedItemIds, turnedDown],
  );
  /** Said to be another year of it: as typed, this once. */
  const asTyped = useRef(false);
  const isAsked = async (
    values: ItemFormValues,
    act: TypedAct,
  ): Promise<boolean> => {
    const settledAs = asTyped.current;
    asTyped.current = false;
    const pick = act === "add" ? onUseTypedMatch : onCheckInTypedMatch;
    if (settledAs || pick === undefined || brandName.trim() !== "") {
      return false;
    }
    const match = await findTyped(client, type, values);
    if (match === null || notIt.includes(match.item.itemId)) return false;
    const year = readVintage(type, values);
    setAsked({
      match,
      act,
      another: year !== undefined && !sameVintage(type, year, match.item),
      read: {
        name: values.name.trim(),
        itemType: type,
        ...(year === undefined ? {} : { year }),
      },
    });
    return true;
  };
  /** The sheet goes, off the history too, before what it was asked for. */
  const answer = (then: () => void) => {
    setAsked(null);
    afterHistorySettles(then);
  };

  const onSubmit: SubmitHandler<ItemFormValues> = async (values) => {
    let settle: (outcome: AddOutcome) => void = () => {};
    onAdding?.({
      onboardingId: itemOnboardingId,
      itemType: type,
      name: values.name.trim(),
      quantity: cellarId === null ? null : quantity,
      cellarId,
      chosen: { input: draftInputFrom(held()), typed: halfTyped },
      outcome: new Promise((resolve) => {
        settle = resolve;
      }),
    });
    const outcome = await add(values);
    onAdding?.(null);
    settle(outcome);
  };
  const add = async (values: ItemFormValues): Promise<AddOutcome> => {
    const stopped: AddOutcome = {
      how: "stopped",
      keep: async () => {
        const status = await latestKeep.current(true);
        return status === "closed" ? status : status !== null;
      },
    };
    if (!(await ready(values))) return stopped;
    if (await isAsked(values, "add")) return stopped;
    let saved = false;
    setElsewhere(false);
    if (!resumed) sayTyping(true);
    try {
      await openSession?.();
      saving();
      if (cellarId !== null) {
        const added = await addTypedBottles({
          urqlClient: client,
          save: (variables) => executeSaveDraft(variables),
          confirm: (variables) => confirmDraft(variables),
          draft: { ...held(), cellarId, values },
          barcode,
          sessionBarcode,
          typedDetails: typedDetails(),
          ...(declinedItemIds.length === 0
            ? {}
            : { decline: (variables) => resolveCandidate(variables) }),
          finish: finish.current,
          onSaved: () => {
            saved = true;
            sessionType.current = type;
            // To finish has it now, or the cellar will: a copy kept here would
            // come back as a drink still to add.
            forget();
          },
        });
        sayTyping(false);
        forget();
        sayUnsaved(added.itemType, added.unsaved);
        onCreated(added.itemId, values.name.trim(), added);
        return {
          how: "added",
          itemId: added.itemId,
          itemType: added.itemType,
          filed: added,
        };
      }
      if (sessionType.current !== type) await saveDraft();
      const itemId = await createOnboardedItem({
        urqlClient: client,
        type,
        onboardingId: itemOnboardingId,
        values,
        brandName,
        barcode,
        sessionBarcode,
        confirmedFields: confirmedFieldsFrom(
          guessed,
          touched,
          values.name,
          typedOver,
        ),
        quantity,
        noCellar,
        finish: finish.current,
      });
      sayTyping(false);
      forget();
      onCreated(itemId, values.name.trim());
      return { how: "added", itemId, itemType: type };
    } catch (cause) {
      if (leaveClosed(cause)) {
        return { how: "over", words: (cause as Error).message };
      }
      if (cause instanceof AlreadyAddedError) {
        sayTyping(false);
        feedback("refuse");
        alreadyAdded.say(cause);
        return { how: "said" };
      }
      // The draft is open still: another cellar is picked here.
      if (cause instanceof CellarRefused && onCellarRefused !== undefined) {
        sayTyping(false);
        feedback("refuse");
        onCellarRefused();
        return { how: "failed", words: cause.message, saved };
      }
      const message =
        cause instanceof Error
          ? cause.message
          : "That didn't go through. Try again in a moment.";
      if (message !== SIGNED_OUT_MESSAGE) sayTyping(false);
      setError("root", { type: "custom", message });
      return cause instanceof BarcodeUnsaved
        ? {
            how: "added",
            itemId: cause.added.itemId,
            itemType: cause.added.itemType,
            filed: cause.added,
            noBarcode: true,
          }
        : { how: "failed", words: message, saved };
    }
  };

  // Kept first: closing the check-in's sheet loses nothing typed here.
  const checkIn: SubmitHandler<ItemFormValues> = async (values) => {
    if (!(await ready(values))) return;
    if (await isAsked(values, "checkIn")) return;
    const status = await keepDraft();
    if (status === null || status === "closed") return;
    const { fields, confirmedFields, vintageAnswer } = draftInputFrom({
      ...held(),
      touched: new Set([...Array.from(touched), "name"]),
    });
    onCheckIn?.({
      values: getValues(),
      brandName,
      details: { fields, confirmedFields, vintageAnswer },
    });
  };

  // N03: validation stopped the submit — say which fields, beside the button,
  // as well as under each one. The layout's summary names every starred field
  // still blank, which includes every column `saveBlocker` checks plus the
  // create form's own stars (sake, tea) — so it leads, and `saveBlocker` only
  // speaks when the stars are all filled (a whitespace-only value, which
  // `required` lets through, is caught by it here and again in `onSubmit`).
  const onInvalid = () => {
    const values = getValues();
    setError("root", {
      type: "custom",
      message:
        requiredSummary(layout, values) ??
        saveBlocker(type, values) ??
        "Check the highlighted fields.",
    });
  };

  const guessedLine = guessedLineOf(
    layout,
    new Set(Array.from(guessed).filter((path) => !settled.includes(path))),
    baseline,
  );
  // W1-10, V1-13: one noun with the draft sheet and To finish, and it is the
  // kind's own ("Add a bag" of coffee).
  const verb =
    cellarId === null
      ? want
        ? "Add to Want to try"
        : "Add to catalog"
      : addCountWords(type, noNumber ? null : quantity);
  // START-10: with nothing read, an empty floor field is "Needed", not
  // something to check, and the primary keeps its verb.
  const typed = Array.from(drafted).every((path) => settled.includes(path));
  // The field is disabled while the form submits, and can't take focus then.
  useEffect(() => {
    if (busy || !toBarcode.current) return;
    toBarcode.current = false;
    barcodeRef.current
      ?.closest("[data-field]")
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
    barcodeRef.current?.focus({ preventScroll: true });
  }, [busy]);
  const field = (path: string, children: ReactNode) => (
    <div data-path={path} className="relative" {...touchOn(path)}>
      <AIDraftField
        source="label"
        drafted={drafted.has(path) && !touched.has(path)}
        confidence={
          guessed.has(path) ? "check" : (confidences[path] ?? undefined)
        }
      >
        {children}
      </AIDraftField>
      {/* F-60 (board add-bottle-17): a floor field still open, with no
          read behind it, is marked plainly. */}
      {openFloor.includes(path) && !drafted.has(path) && (
        <span
          data-slot="floor-mark"
          className="t-micro pointer-events-none absolute top-0 right-0 inline-flex h-5 items-center rounded-sm bg-raised px-1.5 text-ink"
        >
          {typed ? "Needed" : "Check this"}
        </span>
      )}
    </div>
  );

  return (
    <div className="max-w-[600px]">
      {/* noValidate: the required fields carry a native `required`, and the
          browser's own check would cancel the submit before react-hook-form
          runs — so none of N03's messages would ever show. */}
      <form
        ref={formRef}
        // The kept copy is what comes back, not the browser's own refill.
        autoComplete="off"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          // A second tap can come before the first is drawn.
          if (submitting.current) return;
          submitting.current = true;
          void handleSubmit(
            onSubmit,
            onInvalid,
          )(event).finally(() => {
            submitting.current = false;
          });
        }}
      >
        <div
          className="flex flex-col gap-6 pb-4"
          onFocusCapture={(event) => {
            const typing = event.target.matches("input, textarea");
            // A picker's own search box goes without a blur.
            setTypingIn((was) => (typing ? "in" : was && "left"));
          }}
          onBlurCapture={() => setTypingIn((was) => was && "left")}
        >
          {restored && <p className="t-cap m-0 text-ink-2">Your draft</p>}
          {toCheck.length > 0 && guessedLine !== "" && (
            <div className="flex items-center gap-3 rounded-lg bg-raised p-3">
              <p className="t-body min-w-0 flex-1 text-ink-2">
                Guessed: {guessedLine}
              </p>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  feedback("tick");
                  setTouched(
                    (before) =>
                      new Set([...Array.from(before), ...Array.from(guessed)]),
                  );
                }}
              >
                Looks right
              </Button>
            </div>
          )}
          {duplicate && declinedMatch !== undefined && (
            <div
              role="note"
              data-slot="duplicate-warning"
              className="flex flex-col gap-0.5 rounded-lg border border-edge-2 bg-card p-3"
            >
              <p className="t-head text-ink">{declinedMatch.name}</p>
              <p className="t-cap text-ink-2">
                {declinedMatch.summary ?? "Already in the catalog"}
              </p>
            </div>
          )}
          {notFilled.length > 0 && (
            <Alert>
              <Info aria-hidden />
              <AlertTitle>Read from the label but not filled in</AlertTitle>
              <AlertDescription>
                <ul className="list-disc pl-5">
                  {notFilled.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}
          <div className="flex flex-col gap-4">
            {layout.map((entry) => (
              <Fragment
                key={entry.kind === "attribute" ? entry.field.key : entry.kind}
              >
                {field(
                  entryPath(entry),
                  <ItemFormField
                    entry={entry}
                    control={control}
                    disabled={busy}
                  />,
                )}
                {entry.kind === "name" && onUseTypedMatch !== undefined && (
                  <TypeAheadRow
                    type={type}
                    name={current.name ?? ""}
                    inCellar={inCellar}
                    quantity={quantity}
                    excludeItemIds={notIt}
                    disabled={busy}
                    onAdd={onUseTypedMatch}
                    {...(onCheckIn === undefined ||
                    onCheckInTypedMatch === undefined
                      ? {}
                      : { onCheckIn: onCheckInTypedMatch })}
                  />
                )}
                {entry.kind === "description" &&
                  field(
                    "brandName",
                    <BrandPicker
                      // H-55: the maker by its kind's word (Winery, Brewery…).
                      label={PRODUCER_TITLE[type].one}
                      value={brandName}
                      onChange={(next) => {
                        touch("brandName");
                        setBrandName(next);
                      }}
                      disabled={busy}
                    />,
                  )}
              </Fragment>
            ))}
            {/* F-186: flush with the other fields (no left inset). */}
            <Field
              data-field="barcode"
              data-disabled={busy || undefined}
              data-invalid={badBarcode === barcode || undefined}
              className="gap-2 text-ink"
            >
              <FieldLabel htmlFor={barcodeId}>Barcode</FieldLabel>
              <Input
                ref={barcodeRef}
                id={barcodeId}
                aria-invalid={badBarcode === barcode || undefined}
                aria-describedby={
                  badBarcode === barcode ? `${barcodeId}-error` : undefined
                }
                disabled={busy}
                type="text"
                inputMode="numeric"
                value={barcode}
                onChange={(event) => setBarcode(event.target.value)}
              />
              {badBarcode === barcode && (
                <FieldError id={`${barcodeId}-error`}>
                  This doesn’t look like a barcode. Check the number, or clear
                  it to add the drink without it.
                </FieldError>
              )}
            </Field>
          </div>
        </div>
        {/* CROSS-LOT form-sheet footer: quiet "Finish later" left, the
            primary right with its verb and an "n to check" chip. W1-10:
            stuck, it sits on the scroller's foot, not the main's 16 px
            padding above it (a sticky box keeps clear of its scroller's
            padding), so no field shows under it. */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: it only keeps the focus where it is; its buttons do the work. */}
        <div
          data-slot="draft-footer"
          // A press here must not take the focus out of a field first: the
          // count row would come back under the finger, move the button up,
          // and the tap would land on nothing.
          onMouseDown={(event) => {
            if (inField) event.preventDefault();
          }}
          className="sticky -bottom-4 z-10 -mx-4 flex flex-wrap items-center gap-2 border-hair border-t bg-background px-4 py-3"
        >
          {elsewhere && (
            <p role="status" className="t-body m-0 w-full text-ink">
              This draft was changed somewhere else. Check it before you add it.
            </p>
          )}
          {/* CAPTURE-21: beside the button that was tapped, so it is seen. */}
          {errors.root !== undefined && (
            <p role="alert" className="t-body w-full text-danger">
              {errors.root.message}
              {errors.root.message === SIGNED_OUT_MESSAGE && (
                <Button
                  type="button"
                  variant="outline"
                  className="ml-3"
                  onClick={signInAgain(SIGNED_OUT_MESSAGE).undo}
                >
                  Sign in
                </Button>
              )}
            </p>
          )}
          {!(duplicate && (differing === null || !differs)) && (
            <div className="flex w-full gap-2">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                disabled={busy}
                aria-busy={savingLater || undefined}
                onClick={finishLater}
              >
                {savingLater && <Spinner aria-hidden />}
                Finish later
              </Button>
              {onCheckIn !== undefined && (
                <Button
                  type="button"
                  variant={checkInLeads ? "default" : "outline"}
                  className="flex-1"
                  disabled={busy || openFloor.length > 0}
                  onClick={() => void handleSubmit(checkIn, onInvalid)()}
                >
                  Check in
                </Button>
              )}
            </div>
          )}
          {inCellar && (
            // With the keyboard up the row steps aside; the button under it
            // still says the number.
            <CountRow
              value={noNumber ? null : quantity}
              onChange={(next) => {
                setNoNumber(next === null);
                if (next !== null) onQuantity(next);
              }}
              noun={unitNoun(type)}
              busy={busy}
              className={cn("w-full", inField && "pointer-coarse:hidden")}
            />
          )}
          {duplicate && differing === null ? (
            <>
              <Button
                type="button"
                variant="quiet-muted"
                disabled={busy}
                onClick={() => setDiffering({ ...flat })}
              >
                It&rsquo;s a different drink
              </Button>
              <Button
                type="button"
                className="flex-1"
                disabled={busy || (inCellar && noNumber)}
                onClick={onUseDeclined}
              >
                Add that one instead
              </Button>
            </>
          ) : duplicate && !differs ? (
            <>
              <Button
                type="button"
                variant="quiet-muted"
                disabled={busy}
                onClick={onUseDeclined}
              >
                Use that one
              </Button>
              <Button
                type="button"
                className="flex-1 opacity-40"
                aria-disabled
                silent
                onClick={() => feedback("refuse")}
              >
                Change one detail
              </Button>
            </>
          ) : (
            <Button
              variant={checkInLeads && onCheckIn ? "outline" : "default"}
              type={openFloor.length > 0 ? "button" : "submit"}
              className={cn("flex-1", openFloor.length > 0 && "opacity-40")}
              aria-disabled={openFloor.length > 0 || undefined}
              silent={openFloor.length > 0}
              disabled={busy || (inCellar && noNumber)}
              aria-busy={isSubmitting || undefined}
              onClick={openFloor.length > 0 ? jumpToOpen : undefined}
            >
              {isSubmitting && <Spinner aria-hidden />}
              {verb}
              {toCheck.length > 0 && (
                <span className="t-cap rounded-sm bg-background/20 px-1.5 py-0.5">
                  {toCheckLabel(toCheck.length)}
                </span>
              )}
            </Button>
          )}
        </div>
      </form>
      {asked !== null && (
        <TypedMatchSheet
          {...asked}
          quantity={quantity}
          inCellar={inCellar}
          want={want}
          onClose={() => setAsked(null)}
          onNotThis={() => {
            setTurnedDown((all) => [
              ...all,
              { id: asked.match.item.itemId, name: nameKey(asked.read.name) },
            ]);
            setAsked(null);
          }}
          onAsTyped={() =>
            answer(() => {
              asTyped.current = true;
              const go = asked.act === "add" ? onSubmit : checkIn;
              void handleSubmit(go, onInvalid)();
            })
          }
          onPick={() =>
            answer(() =>
              (asked.act === "add" ? onUseTypedMatch : onCheckInTypedMatch)?.(
                asked.match,
              ),
            )
          }
        />
      )}
    </div>
  );
};
