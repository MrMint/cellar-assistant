"use client";

import { useRouter } from "next/navigation";
import { isNil } from "ramda";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  Controller,
  type SubmitHandler,
  useForm,
  useWatch,
} from "react-hook-form";
import { useMutation, useQuery } from "urql";
import { CellarEditQuery } from "@/app/(authenticated)/cellars/[cellarId]/edit/query";
import { IconButton } from "@/components/app/IconButton";
import {
  ChevronLeft,
  ChevronRight,
  Close,
  ICON_STROKE,
  Person,
  Place,
} from "@/components/app/icons";
import { canGoBack } from "@/components/app/nav-history";
import { afterHistorySettles } from "@/components/app/overlays/layers";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { SegmentedControl } from "@/components/app/SegmentedControl";
import { useNavigate } from "@/components/app/useNavigate";
import {
  bottlesLabel,
  cellarNoun,
  type KindCounts,
  kindsHeld,
} from "@/components/cellar/list/model";
import { ApiError } from "@/components/cellar-api/ApiError";
import {
  DeleteCellarButton,
  LeaveCellarButton,
  MyCellarNamesQuery,
} from "@/components/cellar-api/DeleteCellarButton";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { DrinkLogPlacePickerQuery } from "@/components/drink-log/queries";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useAskAgain } from "@/hooks/useAskAgain";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { useReread } from "@/hooks/useReread";
import { useSession } from "@/lib/api/auth-client";
import {
  CellarCardFragment as CellarRowFragment,
  CreateCellarMutation,
  UpdateCellarMutation,
} from "@/lib/api/cellars";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql, readFragment } from "@/lib/api/graphql";
import {
  type ApiFailure,
  failureFromTransport,
  unwrapResult,
} from "@/lib/api/result";
import { useKeptDraft } from "@/lib/drafts/use-kept-draft";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { canAddToCellar, editCoOwnerOptions, userFromProfile } from "./adapter";
import { CoOwnerList, coOwnerSummary } from "./CoOwnerPicker";
import { useAllFriends } from "./useAllFriends";

/** SDL `PermissionType` — the old `Permission_Type_Enum`. */
export type Permission_Type_Enum = "FRIENDS" | "PRIVATE" | "PUBLIC";

/** A cellar's location (L29, H5-186): a place, by id, with its name. */
export type CellarPlace = { id: string; name: string };

/** A place as a kept draft stored it: one, none, or `undefined` (not one). */
const keptPlace = (value: unknown): CellarPlace | null | undefined => {
  if (value === null) return null;
  const { id, name } = (value ?? {}) as Partial<CellarPlace>;
  return typeof id === "string" && typeof name === "string"
    ? { id, name }
    : undefined;
};

interface IFormInput {
  name: string;
  privacy: Permission_Type_Enum;
  co_owners: string[];
  /** The place, none (`null`), or not read (`undefined`: Edit's read failed). */
  place?: CellarPlace | null;
}

/**
 * What `createCellar` / `updateCellar` get (L29). Edit sends only what the
 * person changed since the form opened (`was`), so an out-of-date form never
 * puts back who sees it, or who shares it (RESILIENCE-8). The location goes only
 * when the person chose it: a new cellar with none sends no `placeId`, and
 * Edit sends it only when the field changed (a removed place is `null`), so
 * a rename never clears or overwrites a place, and a place the form could
 * not read is never written.
 */
export const cellarWriteInput = (
  { name, privacy, co_owners, place }: IFormInput,
  {
    editing,
    placeChanged,
    was,
  }: {
    editing: boolean;
    placeChanged: boolean;
    was?: CellarFormProps["defaults"];
  },
): {
  name?: string;
  privacy?: Permission_Type_Enum;
  coOwnerIds?: string[];
  placeId?: string | null;
} => {
  const before = editing ? was : undefined;
  const sameOwners =
    before?.co_owners?.length === co_owners.length &&
    co_owners.every((owner) => before.co_owners?.includes(owner));
  const input = {
    ...(name.trim() === before?.name ? {} : { name: name.trim() }),
    ...(privacy === before?.privacy ? {} : { privacy }),
    ...(sameOwners ? {} : { coOwnerIds: co_owners }),
  };
  if (place === undefined) return input;
  if (!editing) return place === null ? input : { ...input, placeId: place.id };
  if (!placeChanged) return input;
  return { ...input, placeId: place?.id ?? null };
};

/** What the person changed about who shares the cellar, against `was`. */
const coOwnerChange = (was: readonly string[], now: readonly string[]) => ({
  added: now.filter((id) => !was.includes(id)),
  removed: was.filter((id) => !now.includes(id)),
});

/**
 * H-170: that change over the co-owners there are now, so somebody added or
 * removed elsewhere meanwhile stays as they are there.
 */
const withCoOwnerChange = (
  current: readonly string[],
  { added, removed }: ReturnType<typeof coOwnerChange>,
): string[] => [
  ...current.filter((id) => !removed.includes(id)),
  ...added.filter((id) => !current.includes(id)),
];

/** A kept draft's change, from the browser's storage. */
const keptCoOwners = (
  value: unknown,
): ReturnType<typeof coOwnerChange> | undefined => {
  const { added, removed } = (value ?? {}) as Record<string, unknown>;
  if (!Array.isArray(added) || !Array.isArray(removed)) return undefined;
  return { added: added.map(String), removed: removed.map(String) };
};

export type CellarFormProps = {
  onSubmitted: (id: string) => void;
  id?: string;
  defaults?: {
    name?: string;
    privacy?: Permission_Type_Enum;
    co_owners?: string[];
    /** Edit's current place; `undefined` when it could not be read. */
    place?: CellarPlace | null;
  };
  friends: { id: string; displayName: string; avatarUrl: string }[];
  /** Cancel, beside the submit (lot-cellars-shelves-03): back where you were. */
  onCancel?: () => void;
  /**
   * The sheet's head (Cellars-Shelves `add`, `edit`): "New cellar", or the
   * cellar's name over its count (CEL-17). The Co-owners step draws its own.
   */
  head?: { title: string; count?: string };
  /**
   * The creator's name, when a co-owner has the form: only the creator picks
   * co-owners, so they read as text, with who can change them (CELLAR-18).
   */
  coOwnersSetBy?: string;
  /** Under the buttons on the form step: Edit's Delete or Leave cellar row. */
  children?: ReactNode;
};

/**
 * A new cellar's starting values (F-13, FR-4): its privacy is the account's
 * Settings › "Who sees new cellars". Until that is read (or when the read
 * fails) it starts Private, the server's own default, so the form never
 * shows a cellar more widely than the person asked for.
 */
export const newCellarDefaults = (
  privacy: Permission_Type_Enum | null | undefined,
): NonNullable<CellarFormProps["defaults"]> => ({
  name: "",
  privacy: privacy ?? "PRIVATE",
  co_owners: [],
  place: null,
});

/** Settings › "Who sees new cellars", for New cellar's first chip (F-13). */
export const NewCellarPrivacyQuery = graphql(`
  query NewCellarPrivacy {
    me {
      id
      settings {
        defaultCellarPrivacy
      }
    }
  }
`);

/** Who sees it (lot-cellars-shelves-03): the three, each with its one line. */
export const PRIVACY_OPTIONS = [
  { value: "PRIVATE", label: "Private", note: "Only you and co-owners" },
  { value: "FRIENDS", label: "Friends", note: "Your friends can look" },
  { value: "PUBLIC", label: "Public", note: "Anyone can look" },
] as const satisfies readonly {
  value: Permission_Type_Enum;
  label: string;
  note: string;
}[];

/**
 * The count under Edit's title (CEL-17): "27 bottles", "24 bags", or
 * "Empty" — the cellar's one noun, as the index and the shelf count it
 * (F-161, W2-7), never "items".
 */
export const cellarCountLine = (
  itemCount: number,
  types: readonly ApiItemType[] = [],
): string => bottlesLabel(Math.max(0, itemCount), false, cellarNoun(types));

/**
 * F-76 (H5C-cellara-3): the form's face, as Cellars-Shelves `add` draws it
 * (`t-title`, 24/28 at the light weight) and Cellars-desktop `index-new`
 * (`h-s`, the same 24/28 300).
 */
export const CELLAR_FORM_TITLE =
  "t-title m-0 min-w-0 flex-1 wrap-break-word font-light tracking-[-0.015em] text-ink";

/**
 * F-76: a field's label. `t-head` on a phone (Cellars-Shelves `add`); from
 * `md` the dialog's `meta`, 13 px ink-2 (Cellars-desktop `index-new`).
 */
export const CELLAR_FIELD_LABEL = "t-head text-ink md:t-cap md:text-ink-2";

/** Where `CellarForm` draws Cancel and Save: the dialog's footer, or null. */
const FormFooterContext = createContext<HTMLElement | null>(null);

/**
 * The sheet New cellar and Edit cellar share: a bottom sheet, centred at 560
 * where it is wider than a phone (VA-4), and from `md` a dialog whose footer
 * holds the form's buttons, so only the fields scroll in a short window
 * (VA-3, DESK-9).
 */
export function CellarSheet({
  title,
  open,
  onOpenChange,
  className,
  children,
}: CellarSheetProps & {
  title: string;
  className?: string;
  children: ReactNode;
}) {
  const desktop = useMediaQuery(breakpointUp("md"));
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      hideTitle
      className={cn(
        "sm:max-md:max-w-[560px] md:[&_[aria-label=Close]]:z-20",
        className,
      )}
      footer={
        desktop ? (
          <div
            ref={setFooter}
            data-slot="cellar-form-footer"
            className="w-full"
          />
        ) : undefined
      }
    >
      <FormFooterContext.Provider value={footer}>
        {children}
      </FormFooterContext.Provider>
    </ResponsiveDialog>
  );
}

/** The server's own limit on a cellar's name (`requireName`). */
const NAME_MAX = 200;

/** The primary's words (D20): busy keeps its fill and reads "Saving". */
export const cellarPrimaryLabel = (editing: boolean, busy: boolean): string =>
  busy ? "Saving" : editing ? "Save" : "Make cellar";

/**
 * New cellar and Edit cellar (Cellars-Shelves `add`, `edit`): one form, two
 * steps in one sheet. The form step is Name, Who sees it and a Co-owners
 * chevron row (CEL-14); the row opens the people step, a checkable list of
 * friends with Done back to the form.
 *
 * - The primary is `aria-disabled` until there is a name, and says why:
 *   "Add a name first" (CEL-13, RA-4). It stays focusable, and a tap on it
 *   submits nothing.
 * - Busy (D20): the primary keeps its fill, shows the spinner and reads
 *   "Saving"; Cancel is off while it saves.
 * - Name's Return reads Done (A31) and submits once named.
 *
 * `createCellar` / `updateCellar` take the complete co-owner set and diff it
 * server-side, so a co-owner can save a rename. The spinner runs only while
 * submitting or after success; a failure says why, and Sign in when the
 * session ended. What is typed is kept until Save or Cancel.
 */
export const CellarForm = ({
  id,
  onSubmitted,
  friends,
  onCancel,
  head,
  coOwnersSetBy,
  children,
  // The bare form's own default; New cellar passes the account's (F-13).
  defaults: current = newCellarDefaults("FRIENDS"),
}: CellarFormProps) => {
  // What it opened on: a newer read behind the form is not the person's edit.
  const [defaults] = useState(current);
  const {
    control,
    handleSubmit,
    setError,
    clearErrors,
    reset,
    formState: { isSubmitting, isSubmitSuccessful },
  } = useForm<IFormInput>({ defaultValues: defaults });

  const footer = useContext(FormFooterContext);
  const formId = useId();
  const nameId = useId();
  const coOwnersId = useId();
  const whyId = useId();
  const nameNoteId = useId();
  // Where it is's typed text, here so the co-owners step keeps it.
  const [placeText, setPlaceText] = useState("");
  const busy = isSubmitting || isSubmitSuccessful;
  const [step, setStep] = useState<"form" | "co">("form");
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  // VK-5: a phone's sheet has no footer, so on a short one the reason pushed
  // Save out of view: bring both back.
  const buttonsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (failure !== null)
      buttonsRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [failure]);
  // L7, DESK-13: only what was changed is kept, so a cellar changed elsewhere
  // meanwhile is not put back by it (RESILIENCE-8).
  const values = useWatch({ control }) as IFormInput;
  const placeChanged = values.place?.id !== defaults.place?.id;
  const {
    coOwnerIds,
    placeId: _,
    ...edited
  } = cellarWriteInput(
    { ...values, name: values.name ?? "" },
    { editing: true, placeChanged, was: defaults },
  );
  const typed = {
    ...edited,
    ...(coOwnerIds !== undefined && {
      co_owners: coOwnerChange(defaults.co_owners ?? [], coOwnerIds),
    }),
    ...(placeChanged && { place: values.place }),
    ...(placeText.trim() !== "" && { placeText }),
  };
  const formRef = useRef<HTMLFormElement>(null);
  const { restored, forget } = useKeptDraft(
    `cellar:${id ?? "new"}`,
    Object.keys(typed).length === 0 ? null : typed,
    (kept, now) => {
      // Both hold only what was changed, so the newer goes over the older.
      const draft = {
        ...(kept as object | null),
        ...(now as object | null),
      } as Partial<Record<string, unknown>>;
      const place = keptPlace(draft.place);
      const coOwners = keptCoOwners(draft.co_owners);
      const privacy = PRIVACY_OPTIONS.find((o) => o.value === draft.privacy);
      reset(
        {
          ...defaults,
          ...(typeof draft.name === "string" && { name: draft.name }),
          ...(privacy !== undefined && { privacy: privacy.value }),
          ...(coOwners !== undefined && {
            co_owners: withCoOwnerChange(defaults.co_owners ?? [], {
              removed: coOwners.removed,
              added: coOwners.added.filter((added) =>
                friends.some((friend) => friend.id === added),
              ),
            }),
          }),
          ...(place !== undefined && defaults.place !== undefined && { place }),
        },
        { keepDefaultValues: true },
      );
      setPlaceText(typeof draft.placeText === "string" ? draft.placeText : "");
      return kept !== null;
    },
    formRef,
  );
  const name = values.name ?? "";
  const named = name.trim() !== "";
  const tooLong = name.trim().length > NAME_MAX;
  const canSave = named && !tooLong;
  const [mine] = useQuery({
    query: MyCellarNamesQuery,
    requestPolicy: "cache-and-network",
  });
  const names = unwrapResult(mine.data?.myCellars, "CellarConnection");
  // CELLAR-43: said, and still allowed.
  const nameTaken =
    named &&
    names.ok &&
    names.data.edges.some(
      ({ node }) =>
        node.id !== id &&
        node.name.trim().toLowerCase() === name.trim().toLowerCase(),
    );

  const readNow = useReread(CellarEditQuery, { cellarId: id ?? "" });
  const [, createCellar] = useMutation(CreateCellarMutation);
  const [, updateCellar] = useMutation(UpdateCellarMutation);

  const onSubmit: SubmitHandler<IFormInput> = async (values) => {
    const input = cellarWriteInput(values, {
      editing: !isNil(id),
      placeChanged: values.place?.id !== defaults.place?.id,
      was: defaults,
    });
    if (!isNil(id) && Object.keys(input).length === 0) {
      onSubmitted(id);
      return;
    }
    setFailure(null);
    const write = async () => {
      if (isNil(id)) {
        const { data, error } = await createCellar({
          input: { ...input, name: values.name.trim() },
        });
        return { answer: data?.createCellar, error };
      }
      if (input.coOwnerIds !== undefined) {
        // `updateCellar` takes the whole set, so it is made from who shares
        // the cellar at this moment.
        const now = await readNow();
        if (now === undefined) {
          return { answer: null, error: { message: "", networkError: true } };
        }
        const cellar = unwrapResult(now.cellar, "Cellar");
        if (!cellar.ok) return { answer: now.cellar, error: undefined };
        input.coOwnerIds = withCoOwnerChange(
          cellar.data.coOwnerIds,
          coOwnerChange(defaults.co_owners ?? [], input.coOwnerIds),
        );
      }
      const { data, error } = await updateCellar({ cellarId: id, input });
      return { answer: data?.updateCellar, error };
    };
    const { answer, error } = await write();
    const result =
      error === undefined
        ? unwrapResult(answer, "Cellar")
        : { ok: false as const, error: failureFromTransport(error) };

    if (result.ok) {
      forget();
      onSubmitted(readFragment(CellarRowFragment, result.data).id);
    } else {
      setFailure(result.error);
      // Throwing keeps `isSubmitSuccessful` false, so the button stops.
      throw new Error(result.error.message);
    }
  };

  // From md (Cellars-desktop `index-new`): the reason on the left, Cancel and
  // the primary on the right at their own widths.
  // A refused save says why above them, where Save was pressed: the fields
  // scroll away from the footer in a short window.
  const buttons = (
    <>
      {failure !== null && (
        <ApiError title="Couldn’t save this cellar" error={failure} />
      )}
      <div className="flex flex-col gap-2 md:flex-row-reverse md:items-center md:justify-between md:gap-4">
        <div className="flex items-center gap-2">
          {onCancel !== undefined && (
            <Button
              type="button"
              variant="outline"
              aria-disabled={busy || undefined}
              onClick={() => {
                if (busy) return;
                forget();
                onCancel();
              }}
            >
              Cancel
            </Button>
          )}
          <Button
            type="submit"
            form={formId}
            className={cn(
              "flex-1 md:flex-none",
              // D15: off until named, `raised` with an ink-3 label.
              !canSave && "bg-raised text-ink-3 hover:bg-raised",
            )}
            aria-disabled={!canSave || undefined}
            aria-describedby={tooLong ? nameNoteId : named ? undefined : whyId}
            aria-busy={busy || undefined}
          >
            {busy && <Spinner aria-hidden />}
            {cellarPrimaryLabel(!isNil(id), busy)}
          </Button>
        </div>
        {!named && (
          <p id={whyId} className="t-cap m-0 text-ink-2">
            Add a name first
          </p>
        )}
      </div>
    </>
  );

  return (
    <form
      id={formId}
      ref={formRef}
      autoComplete="off"
      className="flex max-w-150 flex-col gap-5"
      data-slot="cellar-form"
      onSubmit={(event) => {
        // Unnamed or already saving: the primary is off, so is Return.
        if (!canSave || busy) {
          event.preventDefault();
          return;
        }
        // CELLAR-20: typed and not picked is no place; say so, keep the text.
        if (placeText.trim() !== "") {
          event.preventDefault();
          setError(
            "place",
            {
              type: "custom",
              message:
                "Pick a place from the list, or clear this. It has to be a listed place.",
            },
            { shouldFocus: false },
          );
          document.getElementById(`${whyId}-place`)?.focus();
          return;
        }
        handleSubmit(onSubmit)(event).catch(() => {
          // Already shown as the failure.
        });
      }}
    >
      {step === "co" && (
        <Controller
          name="co_owners"
          control={control}
          render={({ field }) => (
            <div
              data-slot="co-owners-step"
              className="flex flex-col gap-4 pt-2"
            >
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="-ml-2"
                  aria-label="Back to the cellar"
                  onClick={() => setStep("form")}
                >
                  <ChevronLeft aria-hidden />
                </Button>
                <p className="t-large m-0 text-ink">Co-owners</p>
              </div>
              <p className="t-cap -mt-3 m-0 text-ink-2">
                They can add, pour and edit
              </p>
              <CoOwnerList
                friends={friends}
                value={field.value}
                onChange={field.onChange}
              />
              <Button type="button" onClick={() => setStep("form")}>
                Done
              </Button>
            </div>
          )}
        />
      )}
      {step === "form" && (
        <>
          {head !== undefined && (
            // DESK-28: the count under the title, both clear of the dialog's X.
            // From md it stays put over the scrolling fields, under that X.
            <div className="flex min-w-0 flex-col gap-1 pt-2 md:sticky md:-top-1 md:z-10 md:-mx-6 md:bg-surface-1 md:pr-17 md:pb-2 md:pl-6">
              {/* The dialog's own (sr-only) title is the heading; this is its face. */}
              <p className={CELLAR_FORM_TITLE}>{head.title}</p>
              {head.count !== undefined && (
                <p className="t-cap m-0 text-ink-2 tabular-nums">
                  {head.count}
                </p>
              )}
            </div>
          )}
          {restored && <p className="t-cap -mb-3 m-0 text-ink-2">Your draft</p>}
          <Field>
            <FieldLabel htmlFor={nameId} className={CELLAR_FIELD_LABEL}>
              Name
            </FieldLabel>
            <Controller
              name="name"
              control={control}
              rules={{
                validate: (value) => value.trim() !== "" || "Needs a name",
              }}
              render={({ field, fieldState }) => (
                <>
                  <Input
                    {...field}
                    id={nameId}
                    aria-label="Name"
                    type="text"
                    aria-required
                    autoComplete="off"
                    enterKeyHint="done"
                    placeholder="Name this cellar"
                    // index-new: Name has focus when New cellar opens (from a
                    // click, a key or the route, never a gesture or scroll).
                    autoFocus={isNil(id)}
                    aria-invalid={
                      fieldState.error !== undefined || tooLong || undefined
                    }
                    aria-describedby={
                      tooLong || nameTaken ? nameNoteId : undefined
                    }
                    disabled={isSubmitting}
                  />
                  {fieldState.error?.message && (
                    <p role="alert" className="t-cap m-0 text-danger">
                      {fieldState.error.message}
                    </p>
                  )}
                  {tooLong && (
                    <p
                      id={nameNoteId}
                      role="alert"
                      className="t-cap m-0 text-danger"
                    >
                      Use {NAME_MAX} characters or fewer
                    </p>
                  )}
                  {nameTaken && !tooLong && (
                    <p
                      id={nameNoteId}
                      role="status"
                      className="t-cap m-0 text-ink-2"
                    >
                      You already have a cellar called this
                    </p>
                  )}
                </>
              )}
            />
          </Field>
          <Controller
            name="privacy"
            control={control}
            render={({ field }) => (
              <div className="flex flex-col gap-2">
                <p aria-hidden className={cn("m-0", CELLAR_FIELD_LABEL)}>
                  Who sees it
                </p>
                <SegmentedControl
                  aria-label="Who sees it"
                  value={field.value}
                  onValueChange={field.onChange}
                  options={PRIVACY_OPTIONS}
                />
                <p className="t-cap m-0 text-ink-2">
                  {PRIVACY_OPTIONS.find((o) => o.value === field.value)?.note}
                </p>
              </div>
            )}
          />
          <Controller
            name="co_owners"
            control={control}
            render={({ field }) =>
              coOwnersSetBy !== undefined ? (
                <div
                  data-slot="co-owners-text"
                  className="flex min-w-0 flex-col gap-1"
                >
                  <p className={cn("m-0", CELLAR_FIELD_LABEL)}>Co-owners</p>
                  <p className="t-body m-0 wrap-break-word text-ink">
                    {coOwnerSummary(friends, field.value)}
                  </p>
                  <p className="t-cap m-0 text-ink-2">
                    Only {coOwnersSetBy} can change this
                  </p>
                </div>
              ) : (
                <CoOwnersField
                  id={coOwnersId}
                  friends={friends}
                  value={field.value}
                  disabled={isSubmitting}
                  onOpen={() => setStep("co")}
                />
              )
            }
          />
          <Controller
            name="place"
            control={control}
            render={({ field, fieldState }) =>
              field.value === undefined ? (
                <p className="t-cap m-0 text-ink-2">
                  Couldn’t read where this cellar is. Saving leaves it as it
                  was.
                </p>
              ) : (
                <LocationField
                  place={field.value}
                  onChange={field.onChange}
                  text={placeText}
                  onTextChange={(text) => {
                    setPlaceText(text);
                    clearErrors("place");
                  }}
                  inputId={`${whyId}-place`}
                  error={fieldState.error?.message}
                  disabled={isSubmitting}
                />
              )
            }
          />
          {footer === null ? (
            <div
              ref={buttonsRef}
              data-slot="cellar-form-buttons"
              className="flex scroll-mb-4 flex-col gap-5"
            >
              {buttons}
            </div>
          ) : (
            createPortal(
              <div className="flex flex-col gap-4">{buttons}</div>,
              footer,
            )
          )}
          {children}
        </>
      )}
    </form>
  );
};

/**
 * Co-owners (CEL-14): one button that opens the people step and reads who is
 * chosen. On a phone it is a labelled field, as Cellars-Shelves `add` draws;
 * from md it is the dialog's row (F-286, Cellars-desktop `index-new`): the
 * person glyph, the words Co-owners, who, a chevron, between hairlines.
 */
export function CoOwnersField({
  id,
  friends,
  value,
  onOpen,
  disabled,
}: {
  id: string;
  friends: readonly { id: string; displayName: string; avatarUrl: string }[];
  value: readonly string[];
  onOpen: () => void;
  disabled?: boolean;
}) {
  const summary = coOwnerSummary(friends, value);
  return (
    <Field>
      <FieldLabel htmlFor={id} className={cn("md:hidden", CELLAR_FIELD_LABEL)}>
        Co-owners
      </FieldLabel>
      <button
        id={id}
        type="button"
        data-slot="co-owner-row"
        aria-label={`Co-owners: ${summary === "None" ? "none" : summary}`}
        aria-disabled={disabled || undefined}
        onClick={() => {
          if (!disabled) onOpen();
        }}
        className="flex h-11 w-full items-center gap-2 rounded-md border border-edge-2 bg-card pr-2.5 pl-3 text-left text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2 active:bg-raised aria-disabled:opacity-40 md:h-12 md:gap-2.5 md:rounded-none md:border-x-0 md:bg-transparent md:px-0.5 md:hover:bg-raised"
      >
        <Person
          aria-hidden
          strokeWidth={ICON_STROKE}
          className="hidden size-4 shrink-0 text-ink-2 md:block"
        />
        <span className="t-body hidden min-w-0 flex-1 md:inline">
          Co-owners
        </span>
        <span className="t-body min-w-0 flex-1 truncate md:t-cap md:max-w-1/2 md:flex-none md:text-ink-2">
          {summary}
        </span>
        <ChevronRight
          aria-hidden
          strokeWidth={ICON_STROKE}
          className="size-5 shrink-0 text-ink-3 md:size-4"
        />
      </button>
    </Field>
  );
}

/** How long the place search waits after the last key (as Log a drink's). */
const PLACE_SEARCH_AFTER_MS = 400;

/**
 * Where the cellar is (L29, H5-186; Home reads it for "Near <cellar>"):
 * optional. A search over places by name; the chosen one shows as a row
 * with Remove. No location is a supported answer, so there is no prompt.
 */
export function LocationField({
  place,
  onChange,
  text,
  onTextChange,
  inputId,
  error: refusal,
  disabled,
}: {
  place: CellarPlace | null;
  onChange: (place: CellarPlace | null) => void;
  /** What is typed and not picked yet; the form refuses to save over it. */
  text: string;
  onTextChange: (text: string) => void;
  inputId: string;
  error?: string;
  disabled: boolean;
}) {
  const ids = useId();
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(
      () => setQuery(text.trim()),
      PLACE_SEARCH_AFTER_MS,
    );
    return () => clearTimeout(timer);
  }, [text]);
  const [{ data, fetching, error }] = useQuery({
    query: DrinkLogPlacePickerQuery,
    variables: { query, first: 5 },
    pause: place !== null || query.length < 2,
  });
  const result = unwrapResult(data?.placeSearch, "PlaceSearchConnection");
  const hits = result.ok
    ? result.data.edges.map((edge) => ({
        id: edge.node.place.id,
        name: edge.node.place.displayName ?? edge.node.place.name,
        locality: edge.node.place.locality,
      }))
    : [];
  const searching = place === null && query.length >= 2;

  return (
    <fieldset
      data-slot="cellar-location"
      className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
    >
      {/* The group's legend, not a <label>: the chosen place has no input. */}
      {/* F-263: the same label style as Name and Who sees it. */}
      <legend
        id={`${ids}-label`}
        className={cn("mb-2 p-0", CELLAR_FIELD_LABEL)}
      >
        Where it is
      </legend>
      {place !== null ? (
        <div className="flex min-h-11 items-center gap-3 rounded-md bg-raised pr-1 pl-3">
          <Place aria-hidden className="size-4 shrink-0 text-ink-2" />
          <span className="t-body min-w-0 flex-1 truncate text-ink">
            {place.name}
          </span>
          <IconButton
            aria-label={`Remove ${place.name}`}
            variant="ghost"
            disabled={disabled}
            onClick={() => onChange(null)}
          >
            <Close aria-hidden />
          </IconButton>
        </div>
      ) : (
        <>
          <Input
            id={inputId}
            aria-labelledby={`${ids}-label`}
            type="search"
            value={text}
            onChange={(event) => onTextChange(event.target.value)}
            aria-invalid={refusal !== undefined || undefined}
            aria-describedby={
              refusal === undefined
                ? `${ids}-readers`
                : `${ids}-refusal ${ids}-readers`
            }
            placeholder="A place, if it has one"
            autoComplete="off"
            disabled={disabled}
          />
          {refusal !== undefined && (
            <p
              id={`${ids}-refusal`}
              role="alert"
              className="t-cap m-0 text-danger"
            >
              {refusal}
            </p>
          )}
          {searching && fetching && (
            <p role="status" className="t-cap m-0 text-ink-3">
              Searching places…
            </p>
          )}
          {searching &&
            !fetching &&
            (error !== undefined || (data !== undefined && !result.ok)) && (
              <p className="t-cap m-0 text-ink-3">
                Place search isn’t available right now. You can make the cellar
                without one.
              </p>
            )}
          {searching && !fetching && result.ok && hits.length === 0 && (
            <p className="t-cap m-0 text-ink-3">No places match “{query}”.</p>
          )}
          {hits.length > 0 && (
            <ul
              aria-labelledby={`${ids}-label`}
              className="m-0 flex list-none flex-col divide-y divide-edge overflow-hidden rounded-md bg-raised p-0"
            >
              {hits.map((hit) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    onClick={() => {
                      feedback("tick");
                      onChange({ id: hit.id, name: hit.name });
                      onTextChange("");
                    }}
                    className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:-outline-offset-2 active:bg-sel"
                  >
                    <Place aria-hidden className="size-4 shrink-0 text-ink-3" />
                    <span className="flex min-w-0 flex-col">
                      <span className="t-body truncate text-ink">
                        {hit.name}
                      </span>
                      {hit.locality !== null && (
                        <span className="t-cap truncate text-ink-3">
                          {hit.locality}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <p id={`${ids}-readers`} className="t-cap m-0 text-ink-2">
        Only you, co-owners and friends see this.
      </p>
    </fieldset>
  );
}

/**
 * Edit cellar's read of where the cellar is (L29), and of who made it, for a
 * co-owner's form (CELLAR-18, CELLAR-19). Its own read beside
 * `CellarEditQuery` (route-owned): when it fails, the form leaves the place
 * alone rather than clearing it.
 */
export const CellarLocationQuery = graphql(
  `
  query CellarLocation($cellarId: ID!) {
    cellar(id: $cellarId) {
      __typename
      ... on Cellar {
        id
        createdBy {
          __typename
          id
          displayName
        }
        place {
          __typename
          id
          name
          displayName
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * Where the cellar is, for Edit: what the caller read, else its own read
 * (`CellarEditQuery` is the route's and has no place). A failed read is
 * `undefined`, and the form then never writes a place.
 */
function useCellarLocation(
  cellarId: string,
  known: CellarPlace | null | undefined,
): {
  loading: boolean;
  place: CellarPlace | null | undefined;
  creator?: string;
} {
  const [read] = useQuery({
    query: CellarLocationQuery,
    variables: { cellarId },
    requestPolicy: "network-only",
    pause: known !== undefined,
  });
  if (known !== undefined) return { loading: false, place: known };
  if (read.fetching) return { loading: true, place: undefined };
  const result = unwrapResult(read.data?.cellar, "Cellar");
  if (!result.ok) return { loading: false, place: undefined };
  const place = result.data.place;
  return {
    loading: false,
    creator: result.data.createdBy?.displayName,
    place:
      place === null
        ? null
        : { id: place.id, name: place.displayName ?? place.name },
  };
}

/**
 * Close a route-opened sheet: back where you came from, or to `fallback` on
 * a cold load with no page of ours behind it. Asked once the sheet's own
 * history entry is off (R-91): with it there, there is always one behind.
 */
export function useCloseToParent(fallback: string): () => void {
  const navigate = useNavigate();
  return () =>
    afterHistorySettles(() => {
      if (canGoBack()) navigate.back();
      else navigate.replace(fallback);
    });
}

export type CellarSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Edit cellar's cellar; New cellar takes none. */
  cellarId?: string;
};

/** Each opening starts a fresh form from what the cellar holds then. */
function useOpenCount(open: boolean): number {
  const [opened, setOpened] = useState(0);
  useEffect(() => {
    if (open) setOpened((n) => n + 1);
  }, [open]);
  return opened;
}

function SheetLoading() {
  return (
    <p className="t-body m-0 inline-flex items-center gap-2 pb-4 text-ink-2">
      <Spinner aria-hidden /> Loading…
    </p>
  );
}

/**
 * New cellar (Cellars-Shelves `add`, CEL-12; MC-sheets): a bottom sheet on
 * phones, a dialog from `md` up. Make cellar goes to the new cellar's shelf.
 * `/cellars/add` renders it open (`AddCellarClient`); the index opens it in
 * place.
 */
export function NewCellarSheet({
  open,
  onOpenChange,
  onCreated,
}: CellarSheetProps & {
  /**
   * After Make cellar. Default: close, then push the new shelf. The route
   * passes its own, since its close goes back.
   */
  onCreated?: (id: string) => void;
}) {
  const opened = useOpenCount(open);
  return (
    <CellarSheet
      open={open}
      onOpenChange={onOpenChange}
      title="New cellar"
      className="sm:max-w-[560px]"
    >
      <div data-slot="new-cellar-sheet">
        {open && (
          <NewCellarBody
            key={opened}
            onClose={() => onOpenChange(false)}
            onCreated={onCreated}
          />
        )}
      </div>
    </CellarSheet>
  );
}

/**
 * H5-125: Make cellar closes the sheet, then opens the new shelf. The
 * sheet's close takes its history entry back off a tick later (Back, as a
 * browser pops); a push made before that lands on the sheet's entry and is
 * popped with it, leaving you on the index. So the push waits for the pop.
 */
export const openAfterClose = (close: () => void, open: () => void): void => {
  close();
  afterHistorySettles(open);
};

function NewCellarBody({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated?: (id: string) => void;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const friends = useAllFriends();
  // Network-only: Settings writes the default through a mutation whose
  // result the cache can't tie back to `me.settings`.
  const [setting] = useQuery({
    query: NewCellarPrivacyQuery,
    requestPolicy: "network-only",
  });

  const loading = useFirstLoad(friends.loading || setting.fetching);
  if (loading) return <SheetLoading />;
  return (
    <div className="flex flex-col gap-4">
      {/* A failure partway leaves the friends read so far, with the error. */}
      <FriendsUnread friends={friends} />
      <CellarForm
        head={{ title: "New cellar" }}
        defaults={newCellarDefaults(
          setting.data?.me?.settings.defaultCellarPrivacy,
        )}
        friends={friends.rows.map(userFromProfile)}
        onSubmitted={(id) => {
          if (onCreated !== undefined) {
            onCreated(id);
            return;
          }
          openAfterClose(onClose, () => {
            navigate.push(`/cellars/${id}/items`);
            router.refresh();
          });
        }}
        onCancel={onClose}
      />
    </div>
  );
}

/** VI-3: the friends that couldn't be read, asked again. */
function FriendsUnread({
  friends,
}: {
  friends: ReturnType<typeof useAllFriends>;
}) {
  const { failure, retry } = friends;
  const { askAgain } = useAskAgain(failure !== null, () => retry());
  if (failure === null) return null;
  return (
    <div className="flex flex-col items-start gap-2">
      <ApiError error={failure} />
      <Button type="button" variant="outline" onClick={askAgain}>
        Try again
      </Button>
    </div>
  );
}

/** True until the first read ends: reading again leaves the form up. */
function useFirstLoad(loading: boolean): boolean {
  const [first, setFirst] = useState(true);
  if (first && !loading) setFirst(false);
  return first && loading;
}

type Profile = { id: string; displayName: string; avatarUrl?: string | null };

/** What Edit cellar needs of the cellar: `CellarEditQuery`'s fields. */
export type CellarEditData = {
  id: string;
  name: string;
  privacy: Permission_Type_Enum;
  createdById: string;
  coOwnerIds: readonly string[];
  coOwners: readonly Profile[];
  itemCount: number;
  finishedCount: number;
  /** Bottles per kind, for the count's noun (F-161). */
  itemCounts?: KindCounts | null;
  /**
   * Where it is (L29): the place, none (`null`), or not read (absent), in
   * which case Edit never writes one.
   */
  place?: CellarPlace | null;
};

/**
 * Edit cellar's body (Cellars-Shelves `edit`): the name over its count
 * (CEL-17), the form, and for the creator alone the Delete cellar row, off
 * with its reason while anything is in it (A30). Anyone else who is not an
 * owner gets a line, not a form: `updateCellar` would refuse them anyway.
 */
export function EditCellarBody({
  cellar,
  viewerId,
  viewer = null,
  onSaved,
  onCancel,
}: {
  cellar: CellarEditData;
  viewerId: string | null;
  /** The viewer as a co-owner option; a co-owner is in `coOwners` anyway. */
  viewer?: Profile | null;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const friends = useAllFriends();
  const location = useCellarLocation(cellar.id, cellar.place);
  const loading = useFirstLoad(friends.loading || location.loading);

  if (!canAddToCellar(cellar, viewerId)) {
    return (
      <p className="t-body m-0 pb-4 text-ink-2">
        Only its owners can edit this cellar.
      </p>
    );
  }
  if (loading) return <SheetLoading />;

  const isCreator = viewerId === cellar.createdById;
  const creator = location.creator ?? "the person who made it";
  return (
    <div className="flex flex-col gap-4">
      <FriendsUnread friends={friends} />
      <CellarForm
        id={cellar.id}
        head={{
          title: cellar.name,
          count: cellarCountLine(
            cellar.itemCount,
            kindsHeld(cellar.itemCounts ?? null),
          ),
        }}
        defaults={{
          name: cellar.name,
          privacy: cellar.privacy,
          co_owners: [...cellar.coOwnerIds],
          place: location.place,
        }}
        friends={editCoOwnerOptions({
          friends: friends.rows,
          viewer,
          createdById: cellar.createdById,
          coOwners: cellar.coOwners,
        })}
        onSubmitted={onSaved}
        onCancel={onCancel}
        coOwnersSetBy={isCreator ? undefined : creator}
      >
        {isCreator ? (
          <DeleteCellarButton
            cellarId={cellar.id}
            cellarName={cellar.name}
            itemCount={cellar.itemCount}
            finishedCount={cellar.finishedCount}
          />
        ) : (
          <LeaveCellarButton
            cellarId={cellar.id}
            cellarName={cellar.name}
            creator={creator}
          />
        )}
      </CellarForm>
    </div>
  );
}

/**
 * Edit cellar (Cellars-Shelves `edit`, CEL-15; MC-sheets): the same sheet as
 * New cellar, over the shelf. It reads the cellar when it opens; Save closes
 * it and refreshes what is behind it.
 */
export function EditCellarSheet({
  open,
  onOpenChange,
  cellarId,
}: CellarSheetProps & { cellarId: string }) {
  const opened = useOpenCount(open);
  return (
    <CellarSheet open={open} onOpenChange={onOpenChange} title="Edit cellar">
      <div data-slot="edit-cellar-sheet">
        {open && (
          <EditCellarFetch
            key={`${cellarId}:${opened}`}
            cellarId={cellarId}
            onClose={() => onOpenChange(false)}
          />
        )}
      </div>
    </CellarSheet>
  );
}

function EditCellarFetch({
  cellarId,
  onClose,
}: {
  cellarId: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const session = useSession();
  const viewerId = session.session?.user?.id ?? null;
  const [read] = useQuery({
    query: CellarEditQuery,
    variables: { cellarId },
    requestPolicy: "network-only",
  });
  // H-170: the form opens on the server's answer to this opening. A read
  // after that, or one that fails, leaves it up.
  const [opened, setOpened] = useState<typeof read.data>(undefined);
  const data = opened ?? (read.fetching || read.stale ? undefined : read.data);
  if (opened === undefined && data !== undefined) setOpened(data);
  const reread = useReread(CellarEditQuery, { cellarId });
  const failed = read.error !== undefined && data === undefined;
  const { askAgain, asking } = useAskAgain(failed, reread);

  if (failed && !asking) {
    return (
      <div className="flex flex-col items-start gap-3 pb-4">
        <p role="alert" className="t-body m-0 text-danger">
          Couldn’t open this cellar. Check your connection and try again.
        </p>
        <Button type="button" variant="outline" onClick={askAgain}>
          Try again
        </Button>
      </div>
    );
  }
  if (data === undefined || session.status === "pending") {
    return <SheetLoading />;
  }
  const result = unwrapResult(data.cellar, "Cellar");
  if (!result.ok) {
    return (
      <p role="alert" className="t-body m-0 pb-4 text-danger">
        {result.error.message}
      </p>
    );
  }
  const cellar = result.data;
  return (
    <EditCellarBody
      cellar={{
        ...cellar,
        coOwners: cellar.coOwners.edges.map((edge) => edge.node),
      }}
      viewerId={viewerId}
      onSaved={() => {
        onClose();
        router.refresh();
      }}
      onCancel={onClose}
    />
  );
}
