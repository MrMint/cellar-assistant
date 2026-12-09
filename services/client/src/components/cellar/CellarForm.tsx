"use client";

import { useRouter } from "next/navigation";
import { isNil } from "ramda";
import { type ReactNode, useEffect, useId, useState } from "react";
import {
  Controller,
  type SubmitHandler,
  useForm,
  useWatch,
} from "react-hook-form";
import { useMutation, useQuery } from "urql";
import { CellarEditQuery } from "@/app/(authenticated)/cellars/[cellarId]/edit/query";
import { ChevronLeft } from "@/components/app/icons";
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
import { DeleteCellarButton } from "@/components/cellar-api/DeleteCellarButton";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useSession } from "@/lib/api/auth-client";
import {
  CellarCardFragment as CellarRowFragment,
  CreateCellarMutation,
  UpdateCellarMutation,
} from "@/lib/api/cellars";
import { readFragment } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { canAddToCellar, editCoOwnerOptions, userFromProfile } from "./adapter";
import { CoOwnerList, CoOwnerRow } from "./CoOwnerPicker";
import { useAllFriends } from "./useAllFriends";

/** SDL `PermissionType` — the old `Permission_Type_Enum`. */
export type Permission_Type_Enum = "FRIENDS" | "PRIVATE" | "PUBLIC";

interface IFormInput {
  name: string;
  privacy: Permission_Type_Enum;
  co_owners: string[];
}

export type CellarFormProps = {
  onSubmitted: (id: string) => void;
  id?: string;
  defaults?: {
    name?: string;
    privacy?: Permission_Type_Enum;
    co_owners?: string[];
  };
  friends: { id: string; displayName: string; avatarUrl: string }[];
  /** Cancel, beside the submit (lot-cellars-shelves-03): back where you were. */
  onCancel?: () => void;
  /**
   * The sheet's head (Cellars-Shelves `add`, `edit`): "New cellar", or the
   * cellar's name over its count (CEL-17). The Co-owners step draws its own.
   */
  head?: { title: string; count?: string };
  /** Under the buttons on the form step: Edit's Delete cellar row. */
  children?: ReactNode;
};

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
 * submitting or after success; a failure shows as the root error line.
 */
export const CellarForm = ({
  id,
  onSubmitted,
  friends,
  onCancel,
  head,
  children,
  defaults = {
    name: "",
    privacy: "FRIENDS" as Permission_Type_Enum,
    co_owners: [],
  },
}: CellarFormProps) => {
  const {
    control,
    handleSubmit,
    setError,
    formState: { isSubmitting, errors, isSubmitSuccessful },
  } = useForm<IFormInput>({ defaultValues: defaults });

  const nameId = useId();
  const coOwnersId = useId();
  const whyId = useId();
  const busy = isSubmitting || isSubmitSuccessful;
  const [step, setStep] = useState<"form" | "co">("form");
  const name = useWatch({ control, name: "name" }) ?? "";
  const named = name.trim() !== "";

  const [, createCellar] = useMutation(CreateCellarMutation);
  const [, updateCellar] = useMutation(UpdateCellarMutation);

  const onSubmit: SubmitHandler<IFormInput> = async ({
    name,
    privacy,
    co_owners,
  }) => {
    const input = { name: name.trim(), privacy, coOwnerIds: co_owners };
    const result = isNil(id)
      ? unwrapResult(
          (await createCellar({ input })).data?.createCellar ?? undefined,
          "Cellar",
        )
      : unwrapResult(
          (await updateCellar({ cellarId: id, input })).data?.updateCellar ??
            undefined,
          "Cellar",
        );

    if (result.ok) {
      onSubmitted(readFragment(CellarRowFragment, result.data).id);
    } else {
      setError("root", {
        type: "custom",
        message:
          result.error.message || "Something went wrong please try again...",
      });
      // Throwing keeps `isSubmitSuccessful` false, so the button stops.
      throw new Error(result.error.message);
    }
  };

  return (
    <form
      className="flex max-w-150 flex-col gap-5"
      onSubmit={(event) => {
        // Unnamed or already saving: the primary is off, so is Return.
        if (!named || busy) {
          event.preventDefault();
          return;
        }
        handleSubmit(onSubmit)(event).catch(() => {
          // Already shown as the root error.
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
            <div className="flex min-w-0 items-baseline gap-3 pt-2">
              {/* The dialog's own (sr-only) title is the heading; this is its face. */}
              <p className="t-large m-0 min-w-0 flex-1 wrap-break-word text-ink">
                {head.title}
              </p>
              {head.count !== undefined && (
                <p className="t-cap m-0 shrink-0 text-ink-2 tabular-nums">
                  {head.count}
                </p>
              )}
            </div>
          )}
          <Field>
            <FieldLabel htmlFor={nameId} className="t-head">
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
                    aria-invalid={fieldState.error !== undefined || undefined}
                    disabled={isSubmitting}
                  />
                  {fieldState.error?.message && (
                    <p role="alert" className="t-cap m-0 text-danger">
                      {fieldState.error.message}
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
                <p aria-hidden className="t-head m-0 text-ink">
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
          <Field>
            <FieldLabel htmlFor={coOwnersId} className="t-head">
              Co-owners
            </FieldLabel>
            <Controller
              name="co_owners"
              control={control}
              render={({ field }) => (
                <CoOwnerRow
                  id={coOwnersId}
                  friends={friends}
                  value={field.value}
                  disabled={isSubmitting}
                  onOpen={() => setStep("co")}
                />
              )}
            />
          </Field>
          {errors.root !== undefined && (
            <p role="alert" className="t-body m-0 text-danger">
              {errors.root.message}
            </p>
          )}
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              {onCancel !== undefined && (
                <Button
                  type="button"
                  variant="outline"
                  aria-disabled={busy || undefined}
                  onClick={() => {
                    if (!busy) onCancel();
                  }}
                >
                  Cancel
                </Button>
              )}
              <Button
                type="submit"
                className="flex-1"
                aria-disabled={!named || undefined}
                aria-describedby={named ? undefined : whyId}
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
          {children}
        </>
      )}
    </form>
  );
};

/**
 * Close a route-opened sheet: back where you came from, or to `fallback` on
 * a cold load with nothing behind it.
 */
export function useCloseToParent(fallback: string): () => void {
  const navigate = useNavigate();
  return () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      navigate.back();
    } else {
      navigate.replace(fallback);
    }
  };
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
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="New cellar"
      hideTitle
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
    </ResponsiveDialog>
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

  if (friends.loading) return <SheetLoading />;
  return (
    <div className="flex flex-col gap-4">
      {/* A failure partway leaves the friends read so far, with the error. */}
      {friends.failure !== null && <ApiError error={friends.failure} />}
      <CellarForm
        head={{ title: "New cellar" }}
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

  if (!canAddToCellar(cellar, viewerId)) {
    return (
      <p className="t-body m-0 pb-4 text-ink-2">
        Only its owners can edit this cellar.
      </p>
    );
  }
  if (friends.loading) return <SheetLoading />;

  const isCreator = viewerId === cellar.createdById;
  return (
    <div className="flex flex-col gap-4">
      {friends.failure !== null && <ApiError error={friends.failure} />}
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
        }}
        friends={editCoOwnerOptions({
          friends: friends.rows,
          viewer,
          createdById: cellar.createdById,
          coOwners: cellar.coOwners,
        })}
        onSubmitted={onSaved}
        onCancel={onCancel}
      >
        {isCreator && (
          <DeleteCellarButton
            cellarId={cellar.id}
            cellarName={cellar.name}
            itemCount={cellar.itemCount}
            finishedCount={cellar.finishedCount}
            privacy={cellar.privacy}
            coOwnerIds={cellar.coOwnerIds}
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
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Edit cellar"
      hideTitle
    >
      <div data-slot="edit-cellar-sheet">
        {open && (
          <EditCellarFetch
            key={opened}
            cellarId={cellarId}
            onClose={() => onOpenChange(false)}
          />
        )}
      </div>
    </ResponsiveDialog>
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
    requestPolicy: "cache-and-network",
  });

  if (read.error !== undefined && read.data === undefined) {
    return (
      <p role="alert" className="t-body m-0 pb-4 text-danger">
        Couldn’t read this cellar: {read.error.message}
      </p>
    );
  }
  if (read.data === undefined || session.status === "pending") {
    return <SheetLoading />;
  }
  const result = unwrapResult(read.data.cellar, "Cellar");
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
