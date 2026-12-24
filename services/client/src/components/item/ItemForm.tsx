"use client";

import { useRouter } from "next/navigation";
import {
  Fragment,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  type FieldPath,
  type SubmitHandler,
  useForm,
  useWatch,
} from "react-hook-form";
import { useMutation } from "urql";
import { AIDraftField } from "@/components/app/AIDraftField";
import {
  AI,
  ArrowDown,
  ChevronRight,
  ICON_STROKE,
} from "@/components/app/icons";
import { CheckTag } from "@/components/app/parts/Field";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { useNavigate } from "@/components/app/useNavigate";
import { type MakerOption, MakerSheet } from "@/components/brand/MakerSheet";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { ItemUncheckedFieldsQuery } from "@/components/drink-log/queries";
import {
  ATTRIBUTE_INPUT_KEY,
  attributeChanges,
  attributesFrom,
  attributesToSave,
  ITEM_FORM_RULES,
  isNonVintageText,
  isUnusualStrength,
  itemProblems,
  missingRequiredAttributes,
  NON_VINTAGE,
  staticOptionValues,
} from "@/components/item-api/itemFormRules";
import { useLeaveOnce } from "@/components/make/leave";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { readFragment } from "@/lib/api/graphql";
import { ItemCorrectionQuery } from "@/lib/api/item-correction";
import {
  ItemAttributesFragment,
  ItemCoreFragment,
  ItemSummaryQuery,
  UpdateItemMutation,
} from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { useKeptDraft } from "@/lib/drafts/use-kept-draft";
import { feedback } from "@/lib/feedback";
import { isDrafted } from "@/lib/forms/ai-draft";
import {
  type CorrectionProposal,
  correctionProposals,
} from "@/lib/items/correction";
import type { ExtractionValues } from "@/lib/items/extraction-merge";
import { cn } from "@/lib/utils";
import { formatItemType } from "@/utilities";
import { smartTitleCase } from "@/utilities/smart-title-case";
import {
  brandChangeMessage,
  type ShownBrand,
  useBrandChange,
} from "./brand-change";
import { requiredSummary } from "./form-errors";
import {
  type CorrectionAnswer,
  type CorrectionTools,
  correctionSummary,
  ItemCorrectionPanel,
} from "./ItemCorrectionPanel";
import { ItemFormField } from "./ItemFormField";
import {
  checkPathsIn,
  dateFromYear,
  type EditSlot,
  type EditSurface,
  editEntries,
  editLayout,
  entryPath,
  reviewGuessesLabel,
  slotPath,
  yearFromDate,
} from "./itemFormLayout";
import { KeptDraftNote } from "./KeptDraftNote";
import { LoadingButton } from "./LoadingButton";
import { confirmedFields } from "./parts/item-writes";
import { useServerAnswer } from "./parts/server-answer";
import { saveWords } from "./save-words";
import { shownBrandOf } from "./shown-brand";

export type ItemFormValues = {
  name: string;
  description: string;
  country: string;
  /** By `ITEM_FORM_RULES` key, as strings; booleans are "true"/"false"/"". */
  attributes: Record<string, string>;
};

type ItemFormProps = {
  id: string;
  type: ApiItemType;
  defaultValues: ItemFormValues;
  /** Where a successful save goes (the page the edit was opened from). */
  onSavedHref?: string;
  /**
   * D24: the form in a sheet over the item — a save closes it (and refreshes
   * the page under it) instead of navigating.
   */
  onSaved?: () => void;
  /**
   * Which edit surface (F-103, F-104): the Edit details page (Cellars-Pour
   * `edit`: the AI helpers, every field, the dock on the tab bar) or the Edit
   * item sheet (Cellar-flow `edit`: Name, Maker, the key fields, Save).
   */
  surface?: EditSurface;
  /**
   * X19: the brand the item shows (primary, or first link) — the BrandPicker
   * starts from it, and a change is saved with `replaceItemBrand`. Omitted:
   * no brand field (a caller that does not know the item's brands).
   */
  brand?: ShownBrand | null;
  /** X19: the AI helpers this item supports for its creator. */
  correction?: CorrectionTools | null;
  /**
   * C3: `Item.unconfirmedFields`, the label read's guesses nobody confirmed.
   * Each shown field among them wears "Check this" until it is edited or
   * confirmed ("Looks right"); "n to check" sits beside Save.
   */
  unconfirmed?: readonly string[];
};

/** A value a tap put in a field, and which helper proposed it. */
type Draft = { value: string; source: CorrectionProposal["source"] };

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** What `values` holds at a proposal's path. */
const heldIn = (values: ExtractionValues, path: string): string =>
  path.startsWith("attributes.")
    ? (values.attributes[path.slice("attributes.".length)] ?? "")
    : (values[path as Exclude<keyof ExtractionValues, "attributes">] ?? "");

/** What the form's `values` hold at a path. */
const valueIn = (
  values: ItemFormValues,
  path: "name" | `attributes.${string}`,
): string =>
  path === "name"
    ? values.name
    : (values.attributes[path.slice("attributes.".length)] ?? "");

/** The attribute keys a text suggestion can fill (`SUGGESTIBLE_ITEM_FIELDS`). */
const suggestibleKeys = (type: ApiItemType): string[] =>
  ITEM_FORM_RULES[type].attributes
    .filter(
      (field) =>
        field.kind === "reference" ||
        field.kind === "static" ||
        (field.key === "region" && field.kind === "text"),
    )
    .map((field) => field.key);

/**
 * The six `82450ad1:src/components/{wine,…}/{T}Form.tsx` in edit mode, as one
 * form over `formLayout(type)` — capped at the `sm` breakpoint (600 px) as
 * the old `Box` was, labelled fields (`ItemFormField`, on `ui/field`),
 * `EnumSelect` for reference and enum columns, checkboxes for tea's two
 * flags, the same order
 * and labels. A vintage is a year, as it was (see `dateFromYear`) — or, for a wine,
 * "NV" (X19).
 *
 * What it sends is what changed (L6): a field left alone is omitted, an
 * emptied one is `null` (`attributeChanges`), and a value the item cannot hold
 * is said on its field first (`itemProblems`).
 *
 * **X19, the correction loop.** The edit form now carries the item's brand
 * (the onboarding form's `BrandPicker`, saved with `replaceItemBrand` after
 * the item itself), and — for the creator, where the AI can do it — two
 * helpers above the fields: **Re-read label** and **Suggest details**. Their
 * answers arrive as chips under the fields they concern (`AIDraftField`'s
 * `proposal`): "From label: 2016 · Use", dashed "Suggested: Zinfandel · Use".
 * **Nothing is applied without a tap**; a used value carries the field's AI
 * mark until it is edited, and Save is the only write.
 *
 * Button: "Save", where the old edit form still said "Add" (it was never
 * reachable — the old Edit button was hard-disabled).
 */
export const ItemForm = ({
  id,
  type,
  defaultValues: current,
  onSavedHref,
  onSaved,
  surface = "page",
  brand: currentBrand,
  correction,
  unconfirmed,
}: ItemFormProps) => {
  const router = useRouter();
  const navigate = useNavigate();
  const leaving = useLeaveOnce(navigate);
  const [, updateItem] = useMutation(UpdateItemMutation);
  const brands = useBrandChange(type, id);
  // What it opened on, or last saved: a newer read of the item behind the
  // form is not the person's edit (R-311).
  const [defaultValues, setDefaultValues] = useState(current);
  const [brand, setBrand] = useState(currentBrand);
  const withBrand = brand !== undefined;
  // The surface's rows; no Maker row for a caller that does not know the
  // item's brands.
  const rows = editLayout(type, surface)
    .map((row) => row.filter((slot) => withBrand || slot.kind !== "maker"))
    .filter((row) => row.length > 0);
  const layout = editEntries(rows);
  const shownPaths = rows.flatMap((row) => row.map(slotPath));
  const shownBrand = brand ?? null;
  const [brandName, setBrandName] = useState(shownBrand?.name ?? "");
  const [proposals, setProposals] = useState<readonly CorrectionProposal[]>([]);
  const [drafts, setDrafts] = useState<Readonly<Record<string, Draft>>>({});

  const yearDefaults: Record<string, string> = {};
  for (const entry of layout) {
    if (entry.kind === "attribute" && entry.field.kind === "date") {
      yearDefaults[entry.field.key] = yearFromDate(
        defaultValues.attributes[entry.field.key] ?? "",
      );
    }
  }

  /** The same as the fields show it: years for dates. */
  const [opened, setOpened] = useState<ItemFormValues>({
    ...defaultValues,
    attributes: { ...defaultValues.attributes, ...yearDefaults },
  });
  const {
    control,
    handleSubmit,
    getValues,
    reset,
    setValue,
    setError,
    clearErrors,
    formState: { isSubmitting, errors },
  } = useForm<ItemFormValues>({
    defaultValues: opened,
  });
  const watched = useWatch({ control });

  /** What a path holds now — the brand lives outside react-hook-form. */
  const valueAt = (path: string): string => {
    if (path === "brandName") return brandName;
    if (path.startsWith("attributes.")) {
      return watched.attributes?.[path.slice("attributes.".length)] ?? "";
    }
    const top = watched[path as "name" | "description" | "country"];
    return typeof top === "string" ? top : "";
  };

  /* ------------------------------------------------------------------ */
  /* C3 — "Check this"                                                   */
  /* ------------------------------------------------------------------ */

  // The sheet draws no guesses (Cellar-flow `edit`); the page asks about them.
  const checks =
    surface === "page" ? checkPathsIn(unconfirmed ?? [], shownPaths) : [];
  /** What a path held when the form opened. */
  const initialAt = (path: string): string => {
    if (path === "brandName") return shownBrand?.name ?? "";
    if (path.startsWith("attributes.")) {
      return opened.attributes[path.slice("attributes.".length)] ?? "";
    }
    return opened[path as "name" | "description" | "country"] ?? "";
  };

  // XC-2 (L7): only what was changed is kept, by path, so an item changed
  // elsewhere meanwhile is not put back by it. The sheet draws fewer fields
  // than the page, and must not open on one it can't show.
  const typed = Object.fromEntries(
    shownPaths
      .map((path) => [path, valueAt(path)] as const)
      .filter(([path, value]) => value !== initialAt(path)),
  );
  // H-125: it also hears what was typed before the page woke up.
  const formRef = useRef<HTMLFormElement>(null);
  const { restored, forget } = useKeptDraft(
    `item:${surface}:${id}`,
    Object.keys(typed).length === 0 ? null : typed,
    (kept, now) => {
      const fields: Record<string, unknown> = {
        ...(kept as object | null),
        ...(now as object | null),
      };
      const at = (path: string): string => {
        const value = fields[path];
        return typeof value === "string" ? value : initialAt(path);
      };
      reset(
        {
          name: at("name"),
          description: at("description"),
          country: at("country"),
          attributes: {
            ...opened.attributes,
            ...Object.fromEntries(
              shownPaths
                .filter((path) => path.startsWith("attributes."))
                .map((path) => [path.slice("attributes.".length), at(path)]),
            ),
          },
        },
        { keepDefaultValues: true },
      );
      setBrandName(at("brandName"));
      return kept !== null;
    },
    formRef,
  );
  const discard = () => {
    forget();
    reset(opened, { keepDefaultValues: true });
    setBrandName(shownBrand?.name ?? "");
  };
  // Confirmed with "Looks right", or edited: either clears the mark for good
  // (editing it back does not bring the mark back).
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const edited = checks.filter(
    (path) => !settled.has(path) && valueAt(path) !== initialAt(path),
  );
  const editedKey = edited.join("|");
  useEffect(() => {
    if (editedKey === "") return;
    setSettled((all) => new Set([...Array.from(all), ...editedKey.split("|")]));
  }, [editedKey]);
  const toCheck = checks.filter(
    (path) => !settled.has(path) && !edited.includes(path),
  );
  const confirmField = (path: string) => {
    feedback("tick");
    setSettled((all) => new Set([...Array.from(all), path]));
  };
  /** "n to check": to the first open field, as the floor's refusal does. */
  const goToCheck = () => {
    const first = toCheck[0];
    if (first === undefined) return;
    const field = document.querySelector<HTMLElement>(
      `[data-check-path="${first}"]`,
    );
    field?.scrollIntoView({ block: "center", behavior: "smooth" });
    field
      ?.querySelector<HTMLElement>("input, textarea, button, [tabindex]")
      ?.focus({ preventScroll: true });
  };
  const checkMark = (path: string, label: string, field: ReactNode) => (
    <CheckField
      path={path}
      label={label}
      open={toCheck.includes(path)}
      onConfirm={() => confirmField(path)}
    >
      {field}
    </CheckField>
  );

  /** The form's attributes in the API's terms (years back to dates, NV → null). */
  const wireAttributes = (
    attributes: Record<string, string>,
  ): Record<string, string | number | boolean | null> => {
    const out: Record<string, string> = { ...attributes };
    for (const key of Object.keys(yearDefaults)) {
      out[key] = dateFromYear(
        out[key] ?? "",
        defaultValues.attributes[key] ?? "",
      );
    }
    return attributesToSave(type, out);
  };

  /* ------------------------------------------------------------------ */
  /* X19 — proposals                                                     */
  /* ------------------------------------------------------------------ */

  const fields = ITEM_FORM_RULES[type].attributes.map((field) =>
    field.kind === "date" ? { ...field, kind: "year" as const } : field,
  );
  const order = new Map(shownPaths.map((path, index) => [path, index]));

  const onAnswer = (
    answer: CorrectionAnswer & { abstained?: boolean },
  ): string => {
    if (answer.abstained === true) {
      setProposals([]);
      return correctionSummary({
        kind: answer.kind,
        offered: 0,
        unusable: 0,
        abstained: true,
      });
    }
    const values = getValues();
    const current: ExtractionValues = {
      name: values.name,
      description: values.description,
      country: values.country,
      brandName: withBrand ? brandName : "",
      attributes: values.attributes,
    };
    const defaults =
      answer.brandName === undefined || answer.brandName === null
        ? answer.defaults
        : { ...answer.defaults, brandName: answer.brandName };
    const { proposals: found, unusable } = correctionProposals({
      defaults,
      bagKey: ATTRIBUTE_INPUT_KEY[type],
      fields,
      current,
      source: answer.kind,
      allowedValues: (field) =>
        field.kind === "static" ? staticOptionValues(field.options) : null,
      coerce: (field, value) =>
        field.nonVintage === true && isNonVintageText(value)
          ? NON_VINTAGE
          : field.kind === "year" && ISO_DAY.test(value.trim())
            ? yearFromDate(value.trim())
            : value,
    });
    // N17: a label read shouts; offer the name and brand as the add flow
    // files them, and drop what then matches the field after all.
    const offered = found
      .map((proposal) =>
        proposal.path === "name" || proposal.path === "brandName"
          ? {
              ...proposal,
              value: smartTitleCase(proposal.value),
              display: smartTitleCase(proposal.display),
            }
          : proposal,
      )
      .filter(
        (proposal) =>
          order.has(proposal.path) &&
          proposal.value.trim().toLowerCase() !==
            heldIn(current, proposal.path).trim().toLowerCase(),
      )
      .sort((a, b) => (order.get(a.path) ?? 0) - (order.get(b.path) ?? 0));
    setProposals(offered);
    return correctionSummary({
      kind: answer.kind,
      offered: offered.length,
      unusable: unusable.length,
    });
  };

  const proposalFor = (path: string) =>
    proposals.find((proposal) => proposal.path === path);

  const applyProposal = (proposal: CorrectionProposal) => {
    if (proposal.path === "brandName") {
      setBrandName(proposal.value);
    } else {
      setValue(proposal.path as FieldPath<ItemFormValues>, proposal.value, {
        shouldDirty: true,
        shouldValidate: true,
      });
    }
    setDrafts((all) => ({
      ...all,
      [proposal.path]: { value: proposal.value, source: proposal.source },
    }));
    setProposals((all) => all.filter((other) => other !== proposal));
  };

  const dismissProposal = (proposal: CorrectionProposal) =>
    setProposals((all) => all.filter((other) => other !== proposal));

  /** The `AIDraftField` props for one path: its mark and its chip. */
  const draftProps = (path: string, label: string) => {
    const draft = drafts[path];
    const proposal = proposalFor(path);
    return {
      source: proposal?.source ?? draft?.source ?? "suggested",
      drafted: draft !== undefined && isDrafted(draft.value, valueAt(path)),
      proposal:
        proposal === undefined
          ? undefined
          : {
              display: proposal.display,
              label,
              onUse: () => applyProposal(proposal),
              onDismiss: () => dismissProposal(proposal),
            },
    } as const;
  };

  const emptySuggestible =
    (valueAt("country").trim() === "" ? 1 : 0) +
    suggestibleKeys(type).filter(
      (key) => valueAt(`attributes.${key}`).trim() === "",
    ).length;

  /* ------------------------------------------------------------------ */
  /* Save                                                                */
  /* ------------------------------------------------------------------ */

  // The strength already asked about: saving it again keeps it.
  const [askedStrength, setAskedStrength] = useState<string | null>(null);

  /** Says each changed value the item can't hold on its field (H-15). */
  const holds = (values: ItemFormValues): boolean => {
    clearErrors();
    const strengthPath = "attributes.alcoholContentPercentage";
    const labels = Object.fromEntries(
      layout.map((entry) => [entryPath(entry), entry.label]),
    );
    // A bad value from before the limits, left alone, is not sent.
    const problems = itemProblems(type, values, labels).filter(
      ({ path }) => valueIn(values, path) !== initialAt(path),
    );
    const strength = valueIn(values, strengthPath);
    if (
      problems.length === 0 &&
      strength !== initialAt(strengthPath) &&
      strength !== askedStrength &&
      isUnusualStrength(type, strength)
    ) {
      setAskedStrength(strength);
      problems.push({
        path: strengthPath,
        message: `${strength}% is unusually strong for a ${formatItemType(type).toLowerCase()}. Save again if that’s right.`,
      });
    }
    problems.forEach(({ path, message }, index) => {
      setError(path, { type: "custom", message }, { shouldFocus: index === 0 });
    });
    if (problems.length > 0) feedback("refuse");
    return problems.length === 0;
  };

  const onSubmit: SubmitHandler<ItemFormValues> = async (values) => {
    if (!holds(values)) return;
    const attributes: Record<string, string> = { ...values.attributes };
    for (const key of Object.keys(yearDefaults)) {
      attributes[key] = dateFromYear(
        attributes[key] ?? "",
        defaultValues.attributes[key] ?? "",
      );
    }

    const missing = missingRequiredAttributes(type, attributes);
    if (missing.length > 0) {
      setError("root", {
        type: "custom",
        message: `${missing.map((field) => field.label).join(", ")} cannot be empty.`,
      });
      return;
    }

    // F-162: the guesses settled here ("Looks right", or edited), so the
    // page stops asking about them.
    const confirmed = confirmedFields(
      unconfirmed ?? [],
      new Set([...Array.from(settled), ...edited]),
    );
    const leaveSaved = leaving.begin();
    const response = await updateItem({
      itemId: id,
      type,
      ...(confirmed.length === 0 ? {} : { confirmedFields: confirmed }),
      input: {
        // L6: only what changed; an emptied field is null.
        ...(values.name === defaultValues.name
          ? {}
          : { name: values.name.trim() || null }),
        ...(values.description === defaultValues.description
          ? {}
          : { description: values.description.trim() || null }),
        ...(values.country === defaultValues.country
          ? {}
          : { country: values.country || null }),
        [ATTRIBUTE_INPUT_KEY[type]]: attributeChanges(
          type,
          defaultValues.attributes,
          attributes,
        ),
      },
    });
    const saved = unwrapResult(
      response.data?.updateItem,
      "MutationUpdateItemSuccess",
    );
    if (!saved.ok) {
      setError("root", {
        type: "custom",
        message: saveWords(saved.error.code),
      });
      return;
    }
    // Saved is no longer typed, however the server tidied it (R-312).
    setDefaultValues({ ...values, attributes });
    setOpened(values);
    if (withBrand) {
      const changed = await brands.change(shownBrand, brandName);
      if (!changed.ok) {
        setError("root", {
          type: "custom",
          message: `The details were saved. ${brandChangeMessage(changed.error)}`,
        });
        return;
      }
      const now = changed.changed ? changed.to : shownBrand;
      setBrand(now);
      setBrandName(now?.name ?? "");
    }
    forget();
    if (onSaved !== undefined) {
      onSaved();
    } else if (onSavedHref !== undefined) {
      // Back, not on to the item again: its Back would reopen this form
      // (R-544). It refreshes the page behind itself.
      leaveSaved(onSavedHref);
      return;
    }
    router.refresh();
  };

  // N03: validation stopped the submit — name the fields beside the button.
  const onInvalid = () => {
    setError("root", {
      type: "custom",
      message:
        requiredSummary(layout, getValues()) ?? "Check the highlighted fields.",
    });
  };

  /** One place in a row: a field, or the Maker row. */
  const slot = (one: EditSlot): ReactNode => {
    if (one.kind === "maker") {
      return checkMark(
        "brandName",
        one.label,
        <AIDraftField {...draftProps("brandName", one.label)}>
          <MakerField
            label={one.label}
            itemName={valueAt("name").trim() || defaultValues.name}
            value={brandName}
            shown={shownBrand}
            disabled={isSubmitting}
            onChange={setBrandName}
          />
        </AIDraftField>,
      );
    }
    const path = entryPath(one);
    return checkMark(
      path,
      one.label,
      <AIDraftField {...draftProps(path, one.label)}>
        <ItemFormField entry={one} control={control} disabled={isSubmitting} />
      </AIDraftField>,
    );
  };

  return (
    <div className="flex w-full max-w-[600px] flex-col gap-6">
      {surface === "page" &&
        correction !== undefined &&
        correction !== null && (
          <ItemCorrectionPanel
            type={type}
            itemId={id}
            tools={correction}
            emptySuggestible={emptySuggestible}
            suggestInput={() => {
              const values = getValues();
              return {
                name: values.name,
                brandName: brandName.trim() === "" ? null : brandName.trim(),
                country: values.country === "" ? null : values.country,
                attributes: wireAttributes(values.attributes),
              };
            }}
            onAnswer={onAnswer}
          />
        )}
      {/* noValidate: required fields carry a native `required`, and the
          browser's own check would cancel the submit before react-hook-form
          runs — so none of N03's messages would ever show. */}
      <form
        ref={formRef}
        noValidate
        autoComplete="off"
        onSubmit={handleSubmit(onSubmit, onInvalid)}
      >
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-4">
            {restored && (
              <KeptDraftNote disabled={isSubmitting} onDiscard={discard} />
            )}
            {rows.map((row) =>
              row.length === 1 ? (
                <Fragment key={slotPath(row[0])}>{slot(row[0])}</Fragment>
              ) : (
                // Two fields side by side (Vintage · Strength, Variety ·
                // Region), each half the row.
                <div
                  key={row.map(slotPath).join("|")}
                  data-slot="item-form-pair"
                  className="grid grid-cols-2 items-start gap-3"
                >
                  {row.map((one) => (
                    <div key={slotPath(one)} className="min-w-0">
                      {slot(one)}
                    </div>
                  ))}
                </div>
              ),
            )}
          </div>
          {errors.root !== undefined && (
            <p role="alert" className="t-body text-danger">
              {errors.root.message}
            </p>
          )}
          {/* CROSS-LOT: the primary says its verb; "Review n guesses" beside
              it, naming what it does (ITM-84). ITM-80: the footer stays in
              view at the scroller's foot. The page scrolls inside the shell's
              <main>, whose foot is the tab bar's top edge, so the dock sits
              on the tab bar (FI2-2), not a tab bar's height above it. */}
          <div
            className={cn(
              "sticky z-10 -mx-4 flex gap-3 px-4 py-3",
              // R-480: a sticky foot stops at the scroller's padding, so on
              // the page it goes 16 further, onto the tab bar.
              surface === "page"
                ? "-bottom-4 -mb-4 bg-background"
                : "bottom-0 bg-surface-1",
            )}
            data-slot="item-form-footer"
          >
            {toCheck.length > 0 && (
              <Button
                type="button"
                variant="outline"
                className="shrink-0"
                data-slot="to-check"
                onClick={goToCheck}
              >
                <ArrowDown aria-hidden />
                {reviewGuessesLabel(toCheck.length)}
              </Button>
            )}
            <LoadingButton
              loading={isSubmitting}
              type="submit"
              className="min-w-0 flex-1"
            >
              Save
            </LoadingButton>
          </div>
        </div>
      </form>
    </div>
  );
};

/**
 * A field the label read guessed (CROSS-LOT "Check this"): the tag at the
 * label row's end, and under the field one reason line with "Looks right".
 * Closed, it is just the field.
 */
function CheckField({
  path,
  label,
  open,
  onConfirm,
  children,
}: {
  path: string;
  label: string;
  open: boolean;
  onConfirm: () => void;
  children: ReactNode;
}) {
  if (!open) return children;
  return (
    <div
      data-slot="check-field"
      data-check-path={path}
      className="relative flex flex-col gap-1"
    >
      <CheckTag className="pointer-events-none absolute top-0 right-0" />
      {children}
      <div className="flex min-h-11 items-center gap-2">
        <span className="t-cap inline-flex min-w-0 flex-1 items-center gap-1.5 text-ink-2">
          <AI aria-hidden className="size-3.5 shrink-0" />
          Guessed when you added it
        </span>
        <Button
          type="button"
          variant="quiet"
          className="shrink-0"
          aria-label={`${label} looks right`}
          onClick={onConfirm}
        >
          Looks right
        </Button>
      </div>
    </div>
  );
}

/**
 * The maker the picker shows as chosen: the one picked here, the item's own,
 * or a name typed into "Add …" (not a maker yet — Save makes it).
 */
export const pickedMaker = (
  value: string,
  picked: MakerOption | null,
  shown: ShownBrand | null,
): MakerOption | null => {
  if (value.trim() === "") return null;
  if (picked !== null && picked.name === value) return picked;
  if (shown !== null && shown.name === value) {
    return { id: shown.brandId, name: shown.name };
  }
  return { id: `new:${value}`, name: value };
};

/**
 * The Maker row (Cellars-Pour `edit`, Cellar-flow `edit`): a field-shaped
 * button with a chevron that opens the maker picker (`MakerSheet`,
 * Cellars-Shelves `maker`, `maker-new`). This is where the maker is changed
 * (FR-12, FI2-17): the item page draws no "Wrong maker?" row. A pick only
 * fills the row; Save writes it with the rest (`useBrandChange`).
 */
function MakerField({
  label,
  itemName,
  value,
  shown,
  disabled,
  onChange,
}: {
  label: string;
  itemName: string;
  value: string;
  shown: ShownBrand | null;
  disabled: boolean;
  onChange: (name: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<MakerOption | null>(null);
  return (
    <Field className="gap-2 text-foreground">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <button
        id={id}
        type="button"
        data-slot="maker-field"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => {
          feedback("press");
          setOpen(true);
        }}
        className="t-body flex h-11 w-full min-w-0 items-center gap-2 rounded-md border border-edge-2 bg-card px-3 text-left text-ink outline-none focus-visible:border-act-ink disabled:opacity-40"
      >
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            value === "" && "text-ink-3",
          )}
        >
          {value === "" ? "No maker" : value}
        </span>
        <ChevronRight
          aria-hidden
          strokeWidth={ICON_STROKE}
          className="size-5 shrink-0 text-ink-2"
        />
      </button>
      <MakerSheet
        open={open}
        onOpenChange={setOpen}
        itemName={itemName}
        selected={pickedMaker(value, picked, shown)}
        pending={null}
        error={null}
        onPick={(name, option) => {
          setPicked(option);
          onChange(name);
          setOpen(false);
        }}
      />
    </Field>
  );
}

/**
 * D24 (H-54): Edit is the board's sheet, "Edit item", opened from the item
 * menu over the item — the bottle stays in view and Save closes it. It reads
 * what `ItemEditPage` reads on the server (the item, its brand and AI
 * helpers, its unchecked guesses), here with the client; the `/edit` routes
 * stay for a cold load or a shared link. Only the creator is offered it
 * (`itemMenu`'s Edit details), and `updateItem` refuses anyone else.
 */
export function ItemEditSheet({
  open,
  onOpenChange,
  itemId,
  type,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemId: string;
  type: ApiItemType;
}) {
  // R-314: each opening, and each item, reads for itself.
  const [opening, setOpening] = useState({ open, count: 0 });
  if (opening.open !== open) {
    setOpening({ open, count: opening.count + (open ? 1 : 0) });
  }
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} title="Edit item">
      <div data-slot="item-edit-sheet">
        <ItemEditRead
          key={`${type}:${itemId}:${opening.count}`}
          open={open}
          itemId={itemId}
          type={type}
          onSaved={() => onOpenChange(false)}
        />
      </div>
    </ResponsiveDialog>
  );
}

/**
 * One opening's read. The form mounts once, on the server's answers to this
 * opening, and stays: a read after that is not what it opened on.
 */
function ItemEditRead({
  open,
  itemId,
  type,
  onSaved,
}: {
  open: boolean;
  itemId: string;
  type: ApiItemType;
  onSaved: () => void;
}) {
  const variables = { itemId, type };
  const asked = {
    showing: `${type}:${itemId}`,
    pause: !open,
    requestPolicy: "network-only",
  } as const;
  const summary = useServerAnswer(ItemSummaryQuery, variables, asked);
  const extras = useServerAnswer(ItemCorrectionQuery, variables, asked);
  const unchecked = useServerAnswer(ItemUncheckedFieldsQuery, variables, asked);
  const [form, setForm] = useState<Omit<
    ItemFormProps,
    "id" | "type" | "onSaved"
  > | null>(null);

  const waiting = summary === null || extras === null || unchecked === null;
  const read = unwrapResult(summary?.data?.item, "QueryItemSuccess");
  if (form === null && !waiting && read.ok) {
    const core = readFragment(ItemCoreFragment, read.data.data);
    const attributes = readFragment(
      ItemAttributesFragment,
      read.data.data,
    ) as unknown as Record<string, unknown>;
    // A failed read of the brand or the guesses leaves them out rather than
    // the form: it still edits the item's own columns.
    const correction = unwrapResult(extras?.data?.item, "QueryItemSuccess");
    const checks = unwrapResult(unchecked?.data?.item, "QueryItemSuccess");
    const tools = correction.ok ? correction.data.data.correction : null;
    setForm({
      defaultValues: {
        name: core.name,
        description: core.description ?? "",
        country: core.country ?? "",
        attributes: attributesFrom(attributes, type),
      },
      brand: correction.ok
        ? shownBrandOf(
            correction.data.data.brands.edges.map((edge) => edge.node),
          )
        : undefined,
      unconfirmed: checks.ok ? checks.data.data.unconfirmedFields : [],
      correction:
        tools === null
          ? null
          : {
              canRereadLabel: tools.canRereadLabel,
              canSuggestDetails: tools.canSuggestDetails,
            },
    });
  }

  if (form !== null) {
    return (
      <ItemForm
        id={itemId}
        type={type}
        surface="sheet"
        onSaved={onSaved}
        {...form}
      />
    );
  }
  if (waiting) {
    return (
      <p className="t-body inline-flex items-center gap-2 pb-4 text-ink-2">
        <Spinner aria-hidden /> Reading the details…
      </p>
    );
  }
  if (read.ok) return null;
  return (
    <p role="alert" className="t-body pb-4 text-danger">
      {summary?.error === undefined
        ? read.error.message
        : `Couldn’t read this item: ${summary?.error.message}`}
    </p>
  );
}
