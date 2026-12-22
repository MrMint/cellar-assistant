"use client";

/**
 * The New list and List details form (Social-Lists 25-27, 08): Kind as chips
 * (create only; a new list is how you start a kind you don't have yet, so
 * every kind is offered), Name ("Needs a name"), Description, Who sees it
 * (Only me / Friends / Everyone), and on create "From my ratings" (X16; off
 * by default, Q-87: no surprise actions; on, the server fills the list in
 * the bands your ratings give). While it saves, the primary reads
 * "Creating" or "Saving" (LST-76). The
 * footer is the settled form-sheet footer: quiet Cancel left, the primary
 * right. Picking a kind names an unnamed list ("My beers") until you type a
 * name of your own.
 *
 * From `md` (Lists-desktop `new-list`, DSB-52/53) it sits in the 560
 * dialog: the Kind chips wrap rather than scroll, Who sees it is the
 * segmented control with its line beneath (A131), and the footer is ruled
 * off with the ⌘↩ keycap on the left, Cancel and Create list on the right.
 * ⌘↩ (Ctrl↩ off a Mac) creates from anywhere in the form, once.
 */

import { isNil, isNotNil } from "ramda";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Controller,
  type SubmitHandler,
  useForm,
  useWatch,
} from "react-hook-form";
import { useQuery } from "urql";
import { FilterChip, FilterChipRadioGroup } from "@/components/app/FilterChip";
import { Kbd } from "@/components/app/overlays/Kbd";
import { FieldError, FormField } from "@/components/app/parts/Field";
import { SegmentedControl } from "@/components/app/SegmentedControl";
import { ApiError } from "@/components/cellar-api/ApiError";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { failureFromTransport, SIGNED_OUT_MESSAGE } from "@/lib/api/result";
import { useTypedEarly } from "@/lib/drafts/use-kept-draft";
import {
  type Permission_Type_Enum,
  type TierListResult,
  useTierListActions,
  validateTierListInput,
} from "./actions";
import {
  asPrivacy,
  fromRatingsLine,
  LIST_KINDS,
  PRIVACY_OPTIONS,
  whoSeesLine,
} from "./lists/model";
import {
  changedDetails,
  type ListDetails,
  type NewListDraft,
} from "./lists/new-list-draft";
import { TierListTemplatesQuery } from "./queries";

interface IFormInput {
  name: string;
  description: string;
  privacy: Permission_Type_Enum;
  list_type: string;
}

export type TierListFormProps = {
  /** A kept draft that was read once the form was already in use (R-43). */
  returned?: Partial<NewListDraft> | null;
  onSubmitted: (id: string) => void;
  /** The footer's quiet Cancel (a sheet closes, a page goes back). */
  onCancel?: () => void;
  id?: string;
  defaults?: {
    name?: string;
    description?: string;
    privacy?: Permission_Type_Enum;
    /** Absent: the kind you have rated most (START-31). */
    list_type?: string;
  };
  /**
   * What was typed in this form before it was drawn again, and the kind it
   * opened on: asked once, as it mounts, and used in place of `defaults`.
   */
  soFar?: () => { values: NewListDraft; kind: string } | null;
  /** An edit's list as it was when the form opened: Save sends what differs. */
  saved?: ListDetails;
  /** From my ratings' first position (a restored draft's); off by default. */
  fromRatings?: boolean;
  /**
   * Every change, for the draft a dismissed sheet keeps (LST-77, LISTS-9),
   * with the kind the form opened on.
   */
  onValuesChange?: (values: NewListDraft, startKind: string) => void;
};

/**
 * "My wines" — the name a list started from a type gets until you type one.
 * Exported for the test.
 */
export const defaultListName = (listType: string): string => {
  const label = listTypeOptions.find((option) => option.value === listType);
  return label === undefined ? "" : `My ${label.label.toLowerCase()}`;
};

/**
 * The most a list started from your ratings holds: the server's
 * `MAX_BATCH_ADD` (`@cellar-assistant/contracts`), which the client bundle
 * does not import. Past it, the best ones go on, and the form says so.
 */
export const TEMPLATE_CAP = 100;

/**
 * "12 wines you've rated", "1 place you've rated" — and past the cap, "Your
 * best 100 of the 140 wines you've rated", since only those go on.
 */
export const ratedSummary = (listType: string, count: number): string => {
  const label =
    listTypeOptions.find((option) => option.value === listType)?.label ??
    "entries";
  const noun =
    count === 1
      ? (SINGULAR[listType] ?? label.toLowerCase())
      : label.toLowerCase();
  return count > TEMPLATE_CAP
    ? `Your best ${TEMPLATE_CAP} of the ${count} ${noun} you've rated`
    : `${count} ${noun} you've rated`;
};

/** What a new list starts as before you have rated anything. */
export const FALLBACK_KIND = "wine";

/** START-31: the kind with the most ratings, or null with none. */
export const mostRatedKind = (
  counts: ReadonlyMap<string, number>,
): string | null => {
  let best: string | null = null;
  for (const { value } of listTypeOptions) {
    const count = counts.get(value) ?? 0;
    if (count > (best === null ? 0 : (counts.get(best) ?? 0))) best = value;
  }
  return best;
};

const SINGULAR: Record<string, string> = {
  place: "place",
  wine: "wine",
  beer: "beer",
  spirit: "spirit",
  coffee: "coffee",
  sake: "sake",
  tea: "tea",
};

const listTypeOptions = [
  { value: "place", label: "Places" },
  { value: "wine", label: "Wines" },
  { value: "beer", label: "Beers" },
  { value: "spirit", label: "Spirits" },
  { value: "coffee", label: "Coffees" },
  { value: "sake", label: "Sake" },
  { value: "tea", label: "Teas" },
];

export function TierListForm({
  id,
  onSubmitted,
  onCancel,
  defaults: given = {
    name: "",
    description: "",
    privacy: "PRIVATE" as Permission_Type_Enum,
  },
  soFar,
  saved,
  fromRatings: initialFromRatings = false,
  onValuesChange,
  returned,
}: TierListFormProps) {
  const [before] = useState(() => soFar?.() ?? null);
  const defaults = before?.values ?? given;
  const askedKind = defaults.list_type;
  /** The kind the form opened on: what an untouched form still says. */
  const [startKind, setStartKind] = useState(
    before?.kind ?? askedKind ?? FALLBACK_KIND,
  );
  const firstKind = askedKind ?? startKind;
  const {
    control,
    handleSubmit,
    setError,
    setValue,
    getValues,
    formState: { isSubmitting, errors },
  } = useForm<IFormInput>({
    defaultValues: {
      ...defaults,
      list_type: firstKind,
      name: defaults.name || defaultListName(firstKind),
    },
  });

  const isEditing = isNotNil(id);
  const fieldId = useId();
  const { addTierListAction, editTierListAction } = useTierListActions();

  // X16: what each type would start with, from your ratings.
  const [{ data: templateData }] = useQuery({
    query: TierListTemplatesQuery,
    pause: isEditing,
    // A rating made since the last visit changes the count (and whether the
    // switch is offered at all): show the cached answer, then the fresh one.
    requestPolicy: "cache-and-network",
  });
  const ratedCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const edge of templateData?.me?.tierListTemplates.edges ?? []) {
      counts.set(edge.node.listType, edge.node.ratedCount);
    }
    return counts;
  }, [templateData]);
  /**
   * Who wrote the name: the form (its suggestion), you, or a draft you
   * restored, whose name may be either.
   */
  const nameFrom = useRef<"form" | "person" | "draft">(
    isEditing || defaults.name !== "" ? "draft" : "form",
  );
  /**
   * The new kind's name, in place of an empty one or the old kind's; never
   * in place of one you typed.
   */
  const suggestName = useCallback(
    (from: string, to: string) => {
      const name = getValues("name").trim();
      const suggested =
        nameFrom.current !== "person" && name === defaultListName(from);
      if (name !== "" && !suggested) return;
      nameFrom.current = "form";
      setValue("name", defaultListName(to));
    },
    [getValues, setValue],
  );
  /** The name as it counts: a suggestion always says the kind picked now. */
  const nameNow = useCallback(
    (name: string, kind: string) =>
      nameFrom.current === "form" ? defaultListName(kind) : name,
    [],
  );
  /** The kind is chosen: by a tap, or once by the first answer. */
  const kindSettled = useRef(isEditing || askedKind !== undefined);
  useEffect(() => {
    if (kindSettled.current || templateData === undefined) return;
    kindSettled.current = true;
    const best = mostRatedKind(ratedCounts);
    if (best === null || best === startKind) return;
    setStartKind(best);
    setValue("list_type", best);
    // Not under the caret: leaving the field brings it up to date.
    if (document.activeElement?.id === `${fieldId}-name`) return;
    suggestName(startKind, best);
  }, [fieldId, ratedCounts, setValue, startKind, suggestName, templateData]);
  const listType = useWatch({ control, name: "list_type" });
  const ratedCount = ratedCounts.get(listType) ?? 0;
  const [fromRatings, setFromRatings] = useState(
    before?.values.fromRatings ?? initialFromRatings,
  );

  // LST-77: report each change so a dismissed New list keeps its draft.
  const values = useWatch({ control });
  const report = useRef(onValuesChange);
  report.current = onValuesChange;
  useEffect(() => {
    report.current?.(
      {
        name: nameNow(values.name ?? "", values.list_type ?? startKind),
        description: values.description ?? "",
        privacy: asPrivacy(values.privacy),
        list_type: values.list_type ?? startKind,
        fromRatings,
      },
      startKind,
    );
  }, [values, fromRatings, nameNow, startKind]);
  // Set field by field, not by a new form, so the one being typed in keeps
  // its focus and, on a phone, the keyboard.
  // A form drawn again already opened on it, and on what was typed since.
  const laid = useRef(before === null ? null : returned);
  useEffect(() => {
    if (!returned || returned === laid.current) return;
    laid.current = returned;
    kindSettled.current = true;
    nameFrom.current = "draft";
    for (const field of [
      "name",
      "description",
      "privacy",
      "list_type",
    ] as const) {
      const value = returned[field];
      if (value !== undefined) setValue(field, value);
    }
    if (returned.fromRatings !== undefined)
      setFromRatings(returned.fromRatings);
  }, [returned, setValue]);
  // R-54: focusing a name the form wrote selects it, so typing replaces it.
  // Never a name of your own, nor a restored draft's.
  const nameJustFocused = useRef(false);
  const selectSuggestion = (input: HTMLInputElement) => {
    if (nameFrom.current === "form") input.select();
  };
  // R-190: a suggestion that changes under the focus is selected again, or
  // typing would go after it.
  useLayoutEffect(() => {
    const input = document.activeElement;
    if (nameFrom.current !== "form" || input?.id !== `${fieldId}-name`) return;
    if ((input as HTMLInputElement).value === values.name)
      (input as HTMLInputElement).select();
  }, [fieldId, values.name]);
  const formRef = useRef<HTMLFormElement>(null);
  useTypedEarly(formRef);
  const startsFromRatings = !isEditing && fromRatings && ratedCount > 0;
  const privacy = useWatch({ control, name: "privacy" });

  // One write per submit: a second Enter or ⌘↩ while the first is on its
  // way would otherwise make a second list (`isSubmitting` lags a render).
  const inFlight = useRef(false);
  const onSubmit: SubmitHandler<IFormInput> = async ({
    name,
    description,
    privacy,
    list_type,
  }) => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      await save({
        name: nameNow(name, list_type),
        description,
        privacy,
        list_type,
      });
    } finally {
      inFlight.current = false;
    }
  };

  const save = async ({
    name,
    description,
    privacy,
    list_type,
  }: IFormInput) => {
    let result: TierListResult;

    if (isNil(id)) {
      result = await addTierListAction(
        name,
        description || undefined,
        privacy,
        list_type,
        startsFromRatings ? "RATINGS" : "EMPTY",
      );
    } else {
      const details = { name, description, privacy };
      result = await editTierListAction(
        id,
        saved === undefined ? details : changedDetails(details, saved),
      );
    }

    if (result.success && isNotNil(result.tierListId)) {
      onSubmitted(result.tierListId);
    } else {
      setError("root", {
        type: "custom",
        message: result.error ?? "Couldn’t save the list. Try again.",
      });
    }
  };

  return (
    <form
      ref={formRef}
      autoComplete="off"
      onSubmit={handleSubmit(onSubmit)}
      onKeyDown={(event) => {
        // ⌘↩ / Ctrl↩: Create list (or Save) from any field.
        if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
        event.preventDefault();
        void handleSubmit(onSubmit)();
      }}
      noValidate
      className="flex w-full max-w-[600px] flex-col gap-5"
    >
      {!isEditing && (
        <div className="flex flex-col gap-2">
          <span id={`${fieldId}-kind`} className="t-head text-ink">
            Kind
          </span>
          <Controller
            name="list_type"
            control={control}
            render={({ field: { onChange, value } }) => (
              // F-154 (F-106): one radio group, as SegmentedControl is; the
              // arrows move focus, Space or Enter picks.
              <FilterChipRadioGroup
                aria-labelledby={`${fieldId}-kind`}
                data-vaul-no-drag=""
                // F-223: focus arriving from outside the group (the dialog's
                // opening focus takes the first chip, tabindex -1 or not)
                // lands on the checked chip, the group's one tab stop.
                onFocus={(event) => {
                  const group = event.currentTarget;
                  const from = event.relatedTarget;
                  if (from instanceof Node && group.contains(from)) return;
                  const target = event.target;
                  if (target.getAttribute("aria-checked") !== "false") return;
                  group
                    .querySelector<HTMLElement>('[aria-checked="true"]')
                    ?.focus({ preventScroll: true });
                }}
                // A phone scrolls the chips; the 560 dialog wraps them.
                className="-mx-4 m-0 flex min-w-0 gap-2 overflow-x-auto border-0 px-4 pt-0 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
              >
                {LIST_KINDS.map((kind) => (
                  <FilterChip
                    key={kind.value}
                    role="radio"
                    selected={value === kind.value}
                    disabled={isSubmitting}
                    onClick={() => {
                      kindSettled.current = true;
                      if (value === kind.value) return;
                      onChange(kind.value);
                      // An unnamed list takes the kind's name until you type
                      // one; a name you typed (or a draft's) is never
                      // replaced.
                      suggestName(value, kind.value);
                    }}
                  >
                    {kind.label}
                  </FilterChip>
                ))}
              </FilterChipRadioGroup>
            )}
          />
        </div>
      )}

      <Controller
        name="name"
        control={control}
        rules={{
          validate: (value) =>
            value.trim() === ""
              ? "Needs a name"
              : (validateTierListInput(value, undefined, "PRIVATE") ?? true),
        }}
        render={({ field, fieldState }) => (
          <FormField
            label="Name"
            htmlFor={`${fieldId}-name`}
            error={fieldState.error?.message}
          >
            <Input
              id={`${fieldId}-name`}
              type="text"
              autoComplete="off"
              aria-invalid={fieldState.invalid || undefined}
              disabled={isSubmitting}
              {...field}
              onChange={(event) => {
                nameFrom.current = "person";
                field.onChange(event);
              }}
              onBlur={() => {
                field.onBlur();
                // The ratings' answer may have moved the kind meanwhile.
                const name = nameNow(field.value, getValues("list_type"));
                if (name !== field.value) setValue("name", name);
              }}
              onFocus={(event) => {
                nameJustFocused.current = true;
                selectSuggestion(event.currentTarget);
              }}
              // The tap that focused it puts the caret back after the focus;
              // a second tap places the caret as usual.
              onClick={(event) => {
                if (nameJustFocused.current)
                  selectSuggestion(event.currentTarget);
                nameJustFocused.current = false;
              }}
            />
          </FormField>
        )}
      />

      <Controller
        name="description"
        control={control}
        rules={{
          validate: (value) =>
            validateTierListInput("-", value, "PRIVATE") ?? true,
        }}
        render={({ field, fieldState }) => (
          <FormField
            label="Description"
            htmlFor={`${fieldId}-description`}
            error={fieldState.error?.message}
          >
            <Input
              id={`${fieldId}-description`}
              aria-invalid={fieldState.invalid || undefined}
              type="text"
              autoComplete="off"
              placeholder="Optional"
              disabled={isSubmitting}
              {...field}
            />
          </FormField>
        )}
      />

      <div className="flex flex-col gap-2">
        <span id={`${fieldId}-privacy`} className="t-head text-ink">
          Who sees it
        </span>
        <Controller
          name="privacy"
          control={control}
          render={({ field: { onChange, value } }) => (
            <SegmentedControl
              aria-label="Who sees it"
              options={PRIVACY_OPTIONS}
              value={value}
              onValueChange={onChange}
            />
          )}
        />
        <span className="t-cap text-ink-2">{whoSeesLine(privacy)}</span>
      </div>

      {/* F-218: drawn under who sees it for every kind (Lists-desktop
          `new-list`); a kind with nothing rated is off and disabled. */}
      {!isEditing && (
        <label
          htmlFor={`${fieldId}-from-ratings`}
          // Lists-desktop draws the switch as a plain row in the dialog.
          className="flex min-h-14 items-center justify-between gap-3 rounded-lg border border-edge bg-card px-4 py-2 md:border-0 md:bg-transparent md:px-0"
        >
          <span className="flex min-w-0 flex-col">
            <span className="t-body text-ink">From my ratings</span>
            <span className="t-cap text-ink-2">
              {fromRatingsLine(listType, ratedCount)}
            </span>
          </span>
          <Switch
            id={`${fieldId}-from-ratings`}
            checked={fromRatings && ratedCount > 0}
            onCheckedChange={setFromRatings}
            disabled={isSubmitting || ratedCount === 0}
          />
        </label>
      )}

      {errors.root?.message !== undefined &&
        (errors.root.message === SIGNED_OUT_MESSAGE ? (
          <ApiError
            error={failureFromTransport({ message: errors.root.message })}
          />
        ) : (
          <FieldError>{errors.root.message}</FieldError>
        ))}

      <div className="flex items-center justify-between gap-3 pt-1 md:-mx-6 md:mt-1 md:justify-end md:gap-2 md:border-edge md:border-t md:px-6 md:pt-4">
        {/* The 560 dialog's keycap: ⌘↩ creates (DSB-53). */}
        <span
          aria-hidden
          data-slot="submit-keys"
          className="mr-auto hidden md:inline-flex"
        >
          <Kbd keys="⌘ ↩" />
        </span>
        {onCancel !== undefined ? (
          <Button
            type="button"
            variant="quiet-muted"
            disabled={isSubmitting}
            onClick={onCancel}
            className="md:order-none"
          >
            Cancel
          </Button>
        ) : (
          <span className="md:hidden" />
        )}
        <Button
          type="submit"
          disabled={isSubmitting}
          aria-busy={isSubmitting || undefined}
          aria-keyshortcuts="Meta+Enter Control+Enter"
          className="h-11 px-6"
        >
          {isSubmitting && <Spinner aria-hidden />}
          {isEditing
            ? isSubmitting
              ? "Saving"
              : "Save"
            : isSubmitting
              ? "Creating"
              : "Create list"}
        </Button>
      </div>
    </form>
  );
}
