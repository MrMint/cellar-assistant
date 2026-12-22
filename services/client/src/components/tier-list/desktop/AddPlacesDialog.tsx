"use client";

import {
  type KeyboardEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Check, Close, ICON_STROKE, Search } from "@/components/app/icons";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { CandidateThumb } from "../AddEntryModal";
import {
  type AddEntryCandidate,
  addButtonLabel,
  candidateKey,
  type Picks,
  togglePick,
} from "../add-entry";
import { dropSecondTap } from "../second-tap";
import { markPairReturn } from "./pair-return-focus";
import { type AddPlaceSection, addPlaceSections } from "./panels";

export type AddPlacesDialogProps = {
  open: boolean;
  onClose: () => void;
  /**
   * What the dialog offers before a search (Q-47, L30): "Visited, not
   * ranked" first when there are any, then "Near you · not on this list"
   * (places near your point, from the place search). Entries on the list
   * are taken out here too, whatever the caller passes.
   */
  sections: readonly AddPlaceSection[];
  /** Board hrefs of the entries already on the list (`onListHrefs`). */
  onList: ReadonlySet<string>;
  /** The search field, controlled; the page runs the place search. */
  query: string;
  onQueryChange: (query: string) => void;
  /** The search's rows; null when no search is showing (the sections are). */
  results: readonly AddEntryCandidate[] | null;
  /** A search or the sections are loading. */
  loading?: boolean;
  /** A search or an add that failed, in words. */
  error?: string | null;
  /**
   * Add N places: the picks, in the order picked. The page places each
   * pairwise in turn (`PairwiseDialog`). Never called with none.
   */
  onConfirm: (picks: AddEntryCandidate[]) => void;
  busy?: boolean;
};

/**
 * DSB-74, Lists-desktop `add-place`: a 560 dialog with search and "Near you
 * · not on this list", many picked (a checkbox per row), "2 picked" and
 * "Add 2 places" in the footer. The rows are one multi-select listbox:
 * arrows move, Space or Enter picks, the whole row is the target.
 */
export function AddPlacesDialog({
  open,
  onClose,
  sections,
  onList,
  query,
  onQueryChange,
  results,
  loading = false,
  error = null,
  onConfirm,
  busy = false,
}: AddPlacesDialogProps) {
  const [picks, setPicks] = useState<Picks>(() => new Map());
  const shown = useMemo(
    () =>
      addPlaceSections(
        results === null
          ? sections
          : [{ title: "Results", candidates: results }],
        onList,
      ),
    [results, sections, onList],
  );
  const rows = shown.flatMap((section) => section.candidates);
  const options = useRef(new Map<string, HTMLDivElement>());
  const [active, setActive] = useState<string | null>(null);
  // Picks can only be what the dialog offers now, never an entry on the list.
  const picked = Array.from(picks.values()).filter(
    (candidate) => !onList.has(candidateKey(candidate)),
  );

  const toggle = (candidate: AddEntryCandidate) => {
    feedback("toggle");
    setPicks((current) => togglePick(current, candidate));
  };

  // F-222: what opened the picker, read as it opens (before the dialog
  // takes focus), for the pair dialog to return to.
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    opener.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
  }, [open]);

  const close = () => {
    setPicks(new Map());
    onClose();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = rows.findIndex((row) => candidateKey(row) === active);
    const go = (i: number) => {
      const row = rows[i];
      if (row === undefined) return;
      event.preventDefault();
      const key = candidateKey(row);
      setActive(key);
      options.current.get(key)?.focus();
    };
    if (event.key === "ArrowDown") go(Math.min(rows.length - 1, at + 1));
    else if (event.key === "ArrowUp") go(Math.max(0, at - 1));
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(rows.length - 1);
    else if (event.key === " " || event.key === "Enter") {
      const row = rows[at];
      if (row === undefined) return;
      event.preventDefault();
      toggle(row);
    }
  };

  const firstKey = rows[0] === undefined ? null : candidateKey(rows[0]);
  const tabStop = active ?? firstKey;

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      title="Add a place"
      // F-101: the fixed height's spare room goes to the body (head, body,
      // footer rows), so the search sits under the title, not mid-dialog.
      className="md:h-[756px] md:max-w-[560px] md:grid-rows-[auto_minmax(0,1fr)_auto]"
      footer={
        <div className="flex w-full items-center gap-2">
          <output className="t-cap tabular flex-1 text-ink-2">
            {picked.length > 0 ? `${picked.length} picked` : ""}
          </output>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button
            disabled={picked.length === 0 || busy}
            onClick={(event) => {
              if (picked.length === 0) return;
              feedback("primary");
              dropSecondTap(event);
              markPairReturn(opener.current);
              onConfirm(picked);
            }}
          >
            {busy && <Spinner aria-hidden />}
            {picked.length === 0
              ? "Pick places to add"
              : addButtonLabel(picked.length, "place")}
          </Button>
        </div>
      }
    >
      <div className="flex h-full min-h-0 flex-col gap-3">
        <InputGroup>
          <InputGroupAddon>
            <Search aria-hidden strokeWidth={ICON_STROKE} />
          </InputGroupAddon>
          <InputGroupInput
            type="text"
            enterKeyHint="search"
            aria-label="Search places"
            placeholder="Search places"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
          />
          {query !== "" && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-sm"
                aria-label="Clear search"
                className="relative after:absolute after:-inset-1.5"
                onClick={() => onQueryChange("")}
              >
                <Close aria-hidden strokeWidth={ICON_STROKE} />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>

        {/* F-268: the rows scroll here, under the search and above the
            footer, so none shows behind Cancel or Add at 1280x800. */}
        <div
          data-slot="add-places-rows"
          className="-mx-1 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1"
        >
          {error !== null && (
            <p role="alert" className="t-body m-0 text-danger">
              {error}
            </p>
          )}
          {loading && rows.length === 0 && (
            <div
              role="status"
              aria-label="Loading places"
              className="flex justify-center py-6"
            >
              <Spinner aria-hidden />
            </div>
          )}
          {!loading && rows.length === 0 && error === null && (
            <p className="t-body m-0 py-6 text-center text-ink-2">
              {results === null
                ? "No places near you that aren’t on this list."
                : "No places match. Try other words."}
            </p>
          )}

          {shown.map((section) => {
            const id = `add-places-${section.title.replace(/\W+/g, "-")}`;
            return (
              <div key={section.title} className="flex flex-col gap-1">
                <span id={id} className="t-cap pt-1 text-ink-2">
                  {section.title}
                </span>
                <div
                  role="listbox"
                  aria-multiselectable="true"
                  aria-labelledby={id}
                  tabIndex={-1}
                  onKeyDown={onKeyDown}
                  className="flex flex-col"
                >
                  {section.candidates.map((candidate) => {
                    const key = candidateKey(candidate);
                    const on = picks.has(key);
                    return (
                      // biome-ignore lint/a11y/useKeyWithClickEvents: the listbox's onKeyDown answers Space and Enter.
                      <div
                        key={key}
                        ref={(el) => {
                          if (el === null) options.current.delete(key);
                          else options.current.set(key, el);
                        }}
                        role="option"
                        aria-selected={on}
                        tabIndex={key === tabStop ? 0 : -1}
                        onFocus={() => setActive(key)}
                        onClick={() => toggle(candidate)}
                        className={cn(
                          "flex min-h-14 cursor-default items-center gap-3 rounded-md px-2 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink [@media(hover:hover)]:hover:bg-raised",
                          on && "bg-sel",
                        )}
                      >
                        <CandidateThumb
                          entityType={candidate.entityType}
                          photoUrl={candidate.photoUrl ?? null}
                        />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="t-body truncate text-ink">
                            {candidate.name}
                          </span>
                          {candidate.subtitle !== "" && (
                            <span className="t-cap truncate text-ink-2">
                              {candidate.subtitle}
                            </span>
                          )}
                        </span>
                        <span
                          aria-hidden
                          className={cn(
                            "flex size-5.5 shrink-0 items-center justify-center rounded-[6px] ring-[1.5px] ring-ink-3 ring-inset",
                            on &&
                              "bg-primary text-primary-foreground ring-act-ink",
                          )}
                        >
                          {on && <Check className="size-4" strokeWidth={2} />}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </ResponsiveDialog>
  );
}
