"use client";

import { type Ref, useEffect, useId, useState } from "react";
import {
  type Control,
  type FieldPath,
  type FieldValues,
  useController,
} from "react-hook-form";
import { Check, ChevronDown } from "@/components/app/icons";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  type EnumKey,
  type EnumOption,
  optionsHolding,
} from "@/hooks/enum-options";
import { useEnum } from "@/hooks/useEnum";
import { cn } from "@/lib/utils";

/** H-58: a list longer than this is searched, not scrolled through. */
export const SEARCH_FROM = 15;

/** The `None` row's value: Radix takes no option with an empty one. */
const NONE = "__none";

interface EnumSelectProps<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>,
  K extends EnumKey,
> {
  name: TName;
  control: Control<TFieldValues>;
  enumKey: K;
  label: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  rules?: object;
}

/** How well an option's words fit what was typed: its start, a word, inside. */
const matches = (words: string, typed: string): number => {
  const fold = (text: string) =>
    text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const at = ` ${fold(words)}`;
  const find = fold(typed).trim();
  if (at.startsWith(` ${find}`)) return 1;
  if (at.includes(` ${find}`)) return 0.8;
  return at.includes(find) ? 0.5 : 0;
};

/**
 * H-58: the same field over a long list (Country): the button opens the list
 * under a search box. `modal`, so the list scrolls inside a sheet or dialog.
 */
function SearchSelect({
  id,
  buttonRef,
  label,
  placeholder,
  options,
  value,
  clearable,
  disabled,
  invalid,
  required,
  onChange,
  onBlur,
}: {
  id: string;
  buttonRef: Ref<HTMLButtonElement>;
  label: string;
  placeholder: string;
  options: readonly EnumOption[];
  value: string;
  clearable: boolean;
  disabled: boolean;
  invalid: boolean;
  required: boolean;
  onChange: (value: string) => void;
  onBlur: () => void;
}) {
  const [open, setOpen] = useState(false);
  const chosen = options.find((option) => option.value === value);
  const row = (key: string, words: string, next: string) => (
    <CommandItem
      key={key}
      value={key}
      keywords={[words]}
      className="t-body min-h-11"
      onSelect={() => {
        onChange(next);
        setOpen(false);
      }}
    >
      <span className="min-w-0 flex-1 truncate">{words}</span>
      {next === value && <Check aria-hidden className="size-4 text-act-ink" />}
    </CommandItem>
  );
  return (
    <Popover
      modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) onBlur();
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          id={id}
          ref={buttonRef}
          role="combobox"
          aria-expanded={open}
          aria-haspopup="dialog"
          disabled={disabled}
          aria-disabled={disabled || undefined}
          aria-invalid={invalid || undefined}
          aria-required={required || undefined}
          data-slot="search-select"
          className="t-body flex h-11 w-full min-w-0 max-w-full items-center justify-between gap-2 rounded-md border border-edge-2 bg-card pr-2.5 pl-3 text-base outline-none transition-[border-color] focus-visible:border-act-ink disabled:cursor-not-allowed disabled:opacity-40 aria-invalid:border-danger md:text-sm"
        >
          <span
            className={cn(
              "min-w-0 truncate",
              chosen === undefined ? "text-ink-3" : "text-ink",
            )}
          >
            {chosen?.label ?? placeholder}
          </span>
          <ChevronDown aria-hidden className="size-5 shrink-0 text-ink-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={label}
        className="w-(--radix-popover-trigger-width) p-0"
      >
        <Command
          label={`Search ${label}`}
          defaultValue={value === "" ? undefined : value}
          filter={(_value, typed, keywords) =>
            matches(keywords?.[0] ?? "", typed)
          }
        >
          <CommandInput
            placeholder="Search…"
            className="h-11 text-base md:text-sm"
          />
          <CommandList className="max-h-[min(300px,calc(var(--radix-popover-content-available-height)-48px))] p-1">
            <CommandEmpty>No match</CommandEmpty>
            {clearable && row(NONE, "None", "")}
            {options.map((option) =>
              row(option.value, option.label, option.value),
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/**
 * A labelled select over one enum, bound to a react-hook-form field. Radix
 * `ui/select`: a `combobox` button and a listbox of `option`s, named by its
 * `<label>`, as Joy's was. A long list opens under a search box (H-58), and a
 * field that isn't required can be cleared again with `None` (V2-5).
 */
export function EnumSelect<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>,
  K extends EnumKey,
>({
  name,
  control,
  enumKey,
  label,
  required = false,
  disabled = false,
  placeholder = "Choose one…",
  rules,
}: EnumSelectProps<TFieldValues, TName, K>) {
  const { options, loading, error } = useEnum(enumKey);
  const id = useId();
  const {
    field: { ref, value, onChange, onBlur, name: fieldName },
    fieldState: { error: invalid },
  } = useController({
    name,
    control,
    rules: rules,
  });

  if (error) {
    console.error(`Failed to load enum options for ${enumKey}:`, error);
  }

  // While the options load, the stored value is one of them
  // (`optionsHolding`): a select whose options lack its value shows nothing,
  // and Joy's cleared it outright — which wiped the country of every item
  // past the first page of countries on Save.
  const items = optionsHolding(
    enumKey,
    options,
    value,
    // V1-5: a list that failed to load knows nothing about the value either.
    loading || error !== null,
  );
  const held = typeof value === "string" && value !== "";
  const known = items.some((option) => option.value === value);

  // Once they have loaded, a value that is still not an option is dropped, as
  // Joy's Select dropped it (`optionsHolding` says why: every reference
  // column is a foreign key, and a value that is not a row would fail in the
  // outbox where nobody sees it).
  useEffect(() => {
    if (!loading && held && !known) onChange(null);
  }, [loading, held, known, onChange]);

  // V1-5: nothing to choose from until it has been read again.
  const unread = !loading && error !== null && options.length === 0;
  const unavailable = disabled || loading || unread;
  const prompt = loading
    ? "Loading…"
    : unread
      ? "Not loaded. Check your connection."
      : placeholder;
  const shown = held && known ? String(value) : "";
  const isInvalid = invalid !== undefined;

  // N03: the error is drawn here, under the select — a required pick that is
  // missing says so instead of only scrolling to it.
  return (
    // `text-foreground`: the label and the chosen value inherit their ink,
    // and on a Joy screen the inherited ink is Joy's body-md (ink-2), not the
    // body's — they sat a step dimmer than the Joy labels and values beside
    // them. The invalid state's `text-destructive` still wins.
    <Field
      data-invalid={isInvalid || undefined}
      data-disabled={unavailable || undefined}
      className="min-w-0 gap-2 text-foreground"
    >
      <FieldLabel htmlFor={id} className="gap-1">
        {label}
        {/* The required asterisk is ink-3, as ItemFormField's and
            AuthField's are: the text fields beside these pickers are no
            longer Joy, and a red star on an untouched form reads as an
            error. The data-slot is what tests (and styling) anchor on. */}
        {required && (
          <span
            aria-hidden="true"
            data-slot="label-asterisk"
            className="text-ink-3"
          >
            *
          </span>
        )}
      </FieldLabel>
      {items.length >= SEARCH_FROM ? (
        <SearchSelect
          id={id}
          buttonRef={ref}
          label={label}
          placeholder={prompt}
          options={items}
          value={shown}
          clearable={!required}
          disabled={unavailable}
          invalid={isInvalid}
          required={required}
          onChange={onChange}
          onBlur={onBlur}
        />
      ) : (
        <Select
          name={fieldName}
          value={shown}
          disabled={unavailable}
          onValueChange={(next) => {
            // Radix reports "" only from its hidden native select (no option
            // can be ""), never from a person's pick — so it is not a choice.
            if (next !== "") onChange(next === NONE ? "" : next);
          }}
        >
          <SelectTrigger
            id={id}
            ref={ref}
            onBlur={onBlur}
            // 16px on a phone like `ui/input` (`text-base md:text-sm`), not the
            // vendored trigger's 14px: the value read smaller than every input
            // in the same form.
            className="w-full min-w-0 max-w-full text-base md:text-sm"
            // `disabled` is native here; aria-disabled keeps the anchor the
            // tests (and assistive tech, before hydration) read.
            aria-disabled={unavailable || undefined}
            aria-invalid={isInvalid || undefined}
            aria-required={required || undefined}
          >
            <SelectValue placeholder={prompt} />
          </SelectTrigger>
          <SelectContent position="popper">
            {/* A value held before its option has loaded (a country past the
              first page) is kept, or the select would show it blank —
              `optionsHolding`. */}
            {!required && (
              <SelectItem value={NONE} className="min-h-11">
                None
              </SelectItem>
            )}
            {items.map((option) => (
              <SelectItem
                key={option.value}
                value={option.value}
                className="min-h-11"
              >
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {isInvalid && (
        <FieldError>
          {invalid.message !== undefined && invalid.message !== ""
            ? invalid.message
            : `${label} is required.`}
        </FieldError>
      )}
    </Field>
  );
}
