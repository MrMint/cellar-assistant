"use client";

import {
  createContext,
  Fragment,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type NotifyOptions, notify } from "@/components/app/notify";
import { LogDrinkSheet } from "@/components/drink-log/LogDrinkSheet";
import {
  draftFromEntry,
  type LogSubject,
} from "@/components/drink-log/log-draft";
import { useDrinkLogFeedback } from "@/components/drink-log/useDrinkLogFeedback";

/** A pour's own check-in, and whose it is. */
export type PouredDrink = {
  readonly entryId: string;
  readonly at: string;
  readonly subject: LogSubject;
  /** After the rating is saved, or taken back: re-read. */
  readonly onChanged?: () => void;
};

type PouredToast = Omit<
  NotifyOptions,
  "id" | "secondAction" | "onAutoClose" | "onClose" | "undo"
> & { readonly undo: () => void };

/** Raise a pour's toast, with "Rate it" for as long as that can open. */
type SayPoured = (
  message: string,
  options: PouredToast,
  drink: PouredDrink,
) => void;

const RatePourContext = createContext<SayPoured | null>(null);

/** Keep `node` up under `key`; the same key again draws it anew. */
type KeepUp = (key: string, node: ReactNode) => void;

const KeepUpContext = createContext<KeepUp | null>(null);

/** Null outside a `RatePourProvider`. */
export const useKeepUp = (): KeepUp | null => useContext(KeepUpContext);

/** Only inside a `RatePourProvider`. */
export const useSayPoured = (): SayPoured => {
  const say = useContext(RatePourContext);
  if (say === null) throw new Error("no RatePourProvider");
  return say;
};

/**
 * Where a pour's check-in opens to be rated from its toast (ITEM-11).
 *
 * The toast outlives the sheet that raised it: Next in the shelf's pane, or a
 * pour from another bottle, takes that `PourSheet` away (H-174). So the
 * outermost provider holds the rating: the list the pane stands in, the item
 * page, and the `PourSheet` itself when it stands alone. When that one goes
 * too (the page left), its toasts lose "Rate it" and keep Undo.
 *
 * It keeps up other things whose block may go before they are over, too
 * (`useKeepUp`): a bottle finished in the pane leaves the list, and the pane
 * goes with it (R-446).
 */
export function RatePourProvider({ children }: { children: ReactNode }) {
  const outer = useContext(RatePourContext);
  return outer === null ? <RatePourHost>{children}</RatePourHost> : children;
}

function RatePourHost({ children }: { children: ReactNode }) {
  const [drink, setDrink] = useState<PouredDrink | null>(null);
  const [open, setOpen] = useState(false);
  const [kept, setKept] = useState<ReadonlyMap<string, ReactNode>>(new Map());
  const keepUp = useCallback<KeepUp>(
    (key, node) => setKept((now) => new Map(now).set(key, node)),
    [],
  );
  const here = useRef(false);
  const toasts = useRef(
    new Map<string | number, { message: string; options: PouredToast }>(),
  );

  useEffect(() => {
    const up = toasts.current;
    here.current = true;
    return () => {
      here.current = false;
      for (const [id, { message, options }] of up)
        notify(message, { ...options, id });
      up.clear();
    };
  }, []);

  const say = useCallback<SayPoured>((message, options, poured) => {
    // The pour ended after its pane or page had gone.
    if (!here.current) {
      notify(message, options);
      return;
    }
    let id: string | number | null = null;
    const gone = () => {
      if (id !== null) toasts.current.delete(id);
    };
    id = notify(message, {
      ...options,
      undo: () => {
        gone();
        options.undo();
      },
      secondAction: {
        label: "Rate it",
        ariaLabel: `Rate it: ${poured.subject.itemName}`,
        onClick: () => {
          gone();
          setDrink(poured);
          setOpen(true);
        },
      },
      onAutoClose: gone,
      onClose: gone,
    });
    toasts.current.set(id, { message, options });
  }, []);

  return (
    <RatePourContext.Provider value={say}>
      <KeepUpContext.Provider value={keepUp}>
        {children}
        {Array.from(kept, ([key, node]) => (
          <Fragment key={key}>{node}</Fragment>
        ))}
      </KeepUpContext.Provider>
      {drink !== null && (
        <RatePour
          key={drink.entryId}
          drink={drink}
          open={open}
          onOpenChange={setOpen}
        />
      )}
    </RatePourContext.Provider>
  );
}

function RatePour({
  drink: { entryId, at, subject, onChanged },
  open,
  onOpenChange,
}: {
  drink: PouredDrink;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const onSaved = useDrinkLogFeedback({
    itemName: subject.itemName,
    onChanged,
  });
  const mode = useMemo(
    () =>
      ({
        kind: "edit",
        entryId,
        initial: draftFromEntry({
          score: null,
          note: null,
          tags: [],
          place: null,
          photo: null,
          createdAt: at,
          companionIds: [],
        }),
        canEditCompanions: true,
      }) as const,
    [entryId, at],
  );
  return (
    <LogDrinkSheet
      open={open}
      onOpenChange={onOpenChange}
      subject={subject}
      mode={mode}
      onSaved={onSaved}
    />
  );
}
