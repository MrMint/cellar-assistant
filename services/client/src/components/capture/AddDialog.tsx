"use client";

import {
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { DropZone } from "@/components/app/DropZone";
import { IconButton } from "@/components/app/IconButton";
import {
  ChevronLeft,
  ChevronRight,
  Edit,
  ICON_STROKE,
  Offline,
  Paste,
  Photo,
  Recipe,
  Upload,
} from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import type { OpenAddOptions } from "@/components/app/overlays/app-keys";
import { isTyping, usePageKeys } from "@/components/app/overlays/app-keys";
import { Kbd } from "@/components/app/overlays/Kbd";
import { afterHistorySettles } from "@/components/app/overlays/layers";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { useNavigate } from "@/components/app/useNavigate";
import { ItemOnboarding } from "@/components/common/OnboardingWizard/ItemOnboarding";
import { holdPage } from "@/components/common/OnboardingWizard/left-photo";
import { Button } from "@/components/ui/button";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { libraryImageToDataUrl } from "@/lib/camera/library-image";
import { CameraStreamPool } from "@/lib/camera/stream-pool-context";
import { now as clockNow } from "@/lib/clock";
import { cn } from "@/lib/utils";
import { AddCellarTitle } from "./add/AddCellarTitle";
import { importHref } from "./add/cold-add";
import { CaptureRun } from "./batch/CaptureRun";
import { useLeftRun } from "./batch/left-run";
import { photosOnly } from "./batch/photos-only";
import { showStopped } from "./batch/registry";
import { useCaptures, useStartCaptures } from "./batch/useCaptures";
import type { AddableCellar } from "./CellarPicker";
import type { ImportStart } from "./import/ImportDialog";
import { MenuCapture } from "./MenuCapture";
import { RecipeCapture } from "./RecipeCapture";
import { type SurePlace, SurePlaceProbe } from "./sure-place";
import { WebcamCapture } from "./WebcamCapture";
import {
  lastCellarNow,
  useWhereCellarsRead,
  useWhereOf,
  useWherePick,
} from "./where";

/** Label · Menu · Recipe, the dialog's tabs (Add-desktop `add`). */
export type AddTab = "label" | "menu" | "recipe";
const TABS: readonly { id: AddTab; word: string }[] = [
  { id: "label", word: "Label" },
  { id: "menu", word: "Menu" },
  { id: "recipe", word: "Recipe" },
];

/** The photos a drop, a paste or the picker hands in. */
export const PHOTO_TYPES = ["image/*"] as const;

/**
 * The cellar the dialog adds to: the one you are in, if you may add to it;
 * else the home cellar (FR-27); else the first. Only `cellars` (the viewer's
 * own, from the server) are ever chosen, so a carried id that names a
 * friend's cellar can never become the target.
 */
export const defaultAddCellar = (
  cellars: readonly AddableCellar[],
  whereCellarId: string | undefined,
): string | null =>
  cellars.find((cellar) => cellar.id === whereCellarId)?.id ??
  cellars.find((cellar) => cellar.home === true)?.id ??
  cellars[0]?.id ??
  null;

export { importHref } from "./add/cold-add";

/** The dialog's keys, listed in the keys dialog (Add-desktop `keys`, "In Add"). */
export const ADD_DIALOG_KEYS = {
  title: "In Add",
  rows: [
    { keys: "⌘ V", does: "Paste photos" },
    { keys: "⌘ O", does: "Choose photos" },
    { keys: "T", does: "Type it" },
  ],
} as const;

type View = "drop" | "cam" | "photo";

/** What Add was opened from: the cellar carried in, else the one it is at. */
type AddingFrom = {
  readonly carried: string | undefined;
  readonly here: string | undefined;
};
/** A photo held until the cellar list answers, and the cellar it is for. */
type HeldPhoto = {
  readonly file: File;
  readonly choice: string | null;
  readonly from: AddingFrom;
};

export type AddDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What Add was opened with (MC-add). */
  start?: OpenAddOptions;
  /** The cellars, when the caller has them (tests); else read on open. */
  cellars?: readonly AddableCellar[];
  /**
   * A cellar carried in by URL (`/add?cellar=`, To finish's "Add an item"),
   * preferred over the page's own; only ever one of `cellars` (F-10).
   */
  cellar?: string;
  /**
   * Type it and Import a spreadsheet as a dialog over this page (F-205);
   * without it they go to the `/add/import` route.
   */
  onImport?: (start: ImportStart) => void;
};

/**
 * L22 · Add-desktop `add`: from `md` up, Add is a 560 dialog over the page
 * you are on, not a route. Its title is the cellar picker; Label · Menu ·
 * Recipe are tabs; the drop zone takes a drop, a paste (⌘ V) or Choose
 * photos (⌘ O), and Type it (T) is its equal. Under it, "Use the webcam"
 * (`add-webcam`) and "Import a spreadsheet".
 *
 * A photo goes into the same reads the phone's camera feeds — the label read
 * (`ItemOnboarding`), the menu scan, the recipe read — inside the dialog. A
 * drop of many photos is the batch run (addb's `capture/batch`); until it is
 * mounted here, the first photo is read.
 */
export function AddDialog({
  open,
  onOpenChange,
  start,
  cellars: given,
  cellar: carried,
  onImport,
}: AddDialogProps) {
  // Only the cellars the viewer may add to (creator or co-owner), read
  // through the client, as the where sheet reads them.
  const read = useWhereCellarsRead();
  const where = useWhereOf(read.cellars);
  const pick = useWherePick();
  // Check-in-from-add: Label names a place only when it is sure of it, as on
  // phones; Menu keeps the wider guess. A match never waits here (C13).
  const [sure, setSure] = useState<SurePlace | undefined>();
  const navigate = useNavigate();
  const online = useOnlineStatus();
  const cellars: readonly AddableCellar[] | null = given ?? read.cellars;
  const isListed =
    given !== undefined || (read.cellars !== null && !read.failed);
  // DESK-1: a cellar picked by hand holds while the dialog is open; else it
  // is the carried one, or the one this page is.
  const [picked, setPicked] = useState<string | null>(null);
  const targetOf = (
    choice: string | null,
    from: AddingFrom = { carried, here: where.cellarId },
  ): string | null =>
    cellars === null
      ? null
      : ([choice, from.carried].find((id) =>
          cellars.some((cellar) => cellar.id === id),
        ) ?? defaultAddCellar(cellars, from.here));
  // V1-8 (L3): "Don't add to a cellar", which only a press picks.
  const [none, setNone] = useState(false);
  const cellarId = none ? null : targetOf(picked);
  const [tab, setTab] = useState<AddTab>("label");
  const [view, setView] = useState<View>("drop");
  const [photo, setPhoto] = useState<string | null>(null);
  // The webcam's shot has a time; a dropped file says nothing sure of its own.
  const [takenAt, setTakenAt] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  // R-565: label photos held, in order, until the cellar list answers.
  const [held, setHeld] = useState<readonly HeldPhoto[]>([]);
  const isHolding = held.length > 0;
  /**
   * LB53: for the cellar Add stands for now, whatever page or dialog follows.
   * The last one visited isn't trusted until the list is in (`whereCellar`),
   * so it is taken as it is, and checked against the list then.
   */
  const hold = (
    files: readonly File[],
    choice: string | null,
    here: string | null = where.cellarId ?? lastCellarNow(),
  ) => {
    const from = { carried, here: here ?? undefined };
    setHeld((was) => [
      ...was,
      ...files.map((file) => ({ file, choice, from })),
    ]);
  };
  /**
   * R-620: dropped on Home, they go where its where-block says, as they do
   * once the list is in (`shownDropCellar`): the cellar picked, if it is still
   * theirs; at a place, or at none, the home cellar.
   */
  const holdDropped = (files: readonly File[]) => {
    const isAtPlace =
      pick?.kind === "place" ||
      pick?.kind === "none" ||
      where.place !== undefined;
    const choice = pick?.kind === "cellar" ? pick.id : null;
    // Null, not undefined: no cellar here, so the last one isn't asked for.
    if (isAtPlace) hold(files, choice, null);
    else hold(files, choice);
  };
  /** The `start` whose files are taken already. */
  const taken = useRef<OpenAddOptions | undefined>(undefined);
  const chooser = useRef<HTMLInputElement | null>(null);

  // Listed only while Add is open: a Keys sheet lists the keys its page
  // handles, and Add's are handled only in the dialog (FR-15, F-231).
  usePageKeys(open ? ADD_DIALOG_KEYS : null);

  // H5C-adda-1 · Add-desktop `add-run`: label photos are addb's batch run
  // (MC-captures) into the title's cellar, drawn inline in the dialog.
  const { queue } = useCaptures();
  const startCaptures = useStartCaptures();
  useLeftRun(open, {
    count: held.length,
    problem: read.failed
      ? "failed"
      : isListed && cellarId === null
        ? "no-cellar"
        : null,
    retry: read.retry,
    reopen: () => onOpenChange(true),
  });
  // Held nowhere but here, as a photo not sent yet: the browser asks.
  useEffect(() => (isHolding ? holdPage() : undefined), [isHolding]);
  const running =
    tab === "label" &&
    queue !== null &&
    cellarId !== null &&
    queue.cellarId === cellarId;

  const takeFiles = async (files: readonly File[]) => {
    const images = photosOnly(files);
    if (tab === "label" && !none && !isListed) {
      hold(images, picked);
      return;
    }
    if (tab === "label" && cellarId !== null) {
      if (images.length === 0) return;
      if (running) queue.add(images);
      else startCaptures(images, cellarId);
      setView("drop");
      return;
    }
    const first = images[0];
    if (first === undefined) return;
    if (tab === "label" && images.length > 1) {
      notify("Only the first photo is used", {
        description: none
          ? "Pick a cellar to add several at once."
          : "Make a cellar to add several at once.",
      });
    }
    const shot = await libraryImageToDataUrl(first);
    setPhoto(shot);
    setTakenAt(null);
    setView("photo");
    setRun((n) => n + 1);
  };

  // Each opening starts on the zone, with what Add was opened with.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only an opening resets the dialog.
  useEffect(() => {
    if (!open) return;
    setTab("label");
    setView("drop");
    setPhoto(null);
    // A run stopped with photos unsent is what the dialog shows, wherever it
    // is opened (R-595); off a cellar's page, one still going.
    const isPlain = start === undefined && carried === undefined;
    const resumed = isPlain
      ? (showStopped()?.cellarId ??
        (where.cellarId === undefined ? (queue?.cellarId ?? null) : null))
      : null;
    setPicked(resumed);
    setNone(false);
    if (start?.mode === "type" || start?.mode === "import") {
      goImport(start.mode, targetOf(null));
      return;
    }
    if (start?.files !== undefined && taken.current !== start) {
      taken.current = start;
      holdDropped(photosOnly(start.files));
    }
  }, [open, start]);
  // A run starts wherever the dialog is by now, closed too; the one-photo
  // form (no cellar) only where it can be seen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: takes this render's run.
  useEffect(() => {
    if (!isHolding || (!isListed && !none)) return;
    const into = none
      ? null
      : targetOf(held.at(-1)?.choice ?? null, held.at(-1)?.from);
    if (into !== null) {
      setHeld([]);
      const runs = new Map<string, File[]>();
      for (const { file, choice, from } of held) {
        const target = targetOf(choice, from) ?? into;
        runs.set(target, [...(runs.get(target) ?? []), file]);
      }
      // The last chosen are the run shown.
      const last = runs.get(into) ?? [];
      runs.delete(into);
      for (const [target, files] of runs) {
        startCaptures(files, target);
        // R-601: they leave the count shown here. Closed, `useLeftRun` says it.
        if (open) {
          const name = cellars?.find(({ id }) => id === target)?.name;
          const n = files.length;
          notify(
            `${n} ${n === 1 ? "photo is" : "photos are"} going to ${name ?? "another cellar"}`,
          );
        }
      }
      startCaptures(last, into);
      if (open) setPicked(into);
    } else if (open && tab === "label" && view === "drop") {
      setHeld([]);
      void takeFiles(held.map(({ file }) => file));
    }
  }, [held, isListed, none, cellarId, open, tab, view]);

  // W-a-1: the dialog's history entry has to come off before the push, or
  // the push lands on it (made a replace) and the dialog's Back pops it.
  // F-205: a shell that holds imports' dialog opens it over this page.
  const goImport = (mode: "type" | "import", into = cellarId) => {
    const href = importHref(mode, into);
    onOpenChange(false);
    afterHistorySettles(() =>
      onImport !== undefined
        ? onImport({ mode, ...(into === null ? {} : { cellar: into }) })
        : navigate.push(href),
    );
  };
  /** Both fill a cellar, so with none picked they ask for one (L3). */
  const pressImport = (mode: "type" | "import") => {
    if (none) {
      notify("Pick a cellar first", {
        description:
          mode === "type"
            ? "Type it adds bottles to a cellar."
            : "A spreadsheet adds bottles to a cellar.",
      });
      return;
    }
    goImport(mode);
  };
  // H-14: `ItemOnboarding` keeps a half-typed bottle in To finish when its
  // Close is pressed, then presses it again; if it can't be kept, it doesn't.
  // The dialog's own ways out all press that Close, which is never drawn.
  const formClose = useRef<HTMLButtonElement>(null);
  const afterForm = useRef<() => void>(() => {});
  const leaveForm = (then: () => void) => {
    if (formClose.current === null) {
      then();
      return;
    }
    afterForm.current = then;
    formClose.current.click();
  };
  const onDialogChange = (next: boolean) => {
    if (next) onOpenChange(true);
    else leaveForm(() => onOpenChange(false));
  };
  const inRun = view === "drop" && running;
  const labelForm = view === "photo" && tab === "label";
  const choose = () => chooser.current?.click();
  const back = () => {
    setView("drop");
    setPhoto(null);
  };
  const pickTab = (next: AddTab) => {
    setTab(next);
    back();
  };

  const onPaste = (event: ClipboardEvent) => {
    // The run's strip takes its own paste ("Drop more, or paste").
    if (view !== "drop" || running || event.defaultPrevented) return;
    const files = Array.from(event.clipboardData.files);
    if (files.length === 0) return;
    event.preventDefault();
    void takeFiles(files);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (view !== "drop" || isTyping(event.target)) return;
    // C-add-9: a popover (the title's cellar list) portals out of the
    // dialog, and React still bubbles its keys here; they are its own.
    if (
      !(event.target instanceof Node) ||
      !event.currentTarget.contains(event.target)
    ) {
      return;
    }
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === "o") {
      event.preventDefault();
      choose();
    } else if (
      !mod &&
      !event.altKey &&
      event.key.toLowerCase() === "t" &&
      tab === "label"
    ) {
      event.preventDefault();
      pressImport("type");
    }
  };

  const current = cellars?.find((cellar) => cellar.id === cellarId);
  const title =
    tab === "menu"
      ? "Scan a menu"
      : tab === "recipe"
        ? "Add a recipe"
        : none
          ? "Add to the catalog"
          : current === undefined
            ? "Add"
            : `Add to ${current.name}`;

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onDialogChange}
      title={title}
      hideTitle
      // F-133 (F-42): switching Label · Menu · Recipe keeps the box's
      // tallest height instead of jumping by the body's difference.
      holdHeight
      className="gap-0 p-0 sm:max-w-[560px]"
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the dialog hears ⌘ V, ⌘ O and T from anywhere inside it (Add-desktop § Keys). */}
      <div
        data-slot="add-dialog"
        onPaste={onPaste}
        onKeyDown={onKeyDown}
        // CAPTURE-26, H-46: the body scrolls, so the title and X stay in view.
        className="flex max-h-[calc(85dvh-2px)] flex-col"
      >
        <SurePlaceProbe
          {...(where.onPlacePage === true && where.place !== undefined
            ? { page: where.place }
            : {})}
          onPlace={setSure}
        />
        <header className="flex min-h-18 items-center gap-1 pt-4 pr-14 pb-3 pl-6">
          {view !== "drop" && (
            // LB39: from `md` Back is the round one with an outline.
            <IconButton
              variant="outline"
              aria-label="Back"
              onClick={() => leaveForm(back)}
              className="mr-2 shrink-0"
            >
              <ChevronLeft aria-hidden />
            </IconButton>
          )}
          {tab === "label" && !labelForm ? (
            <div className="flex min-w-0 flex-col items-start pr-3">
              <AddCellarTitle
                cellars={cellars ?? []}
                value={cellarId}
                none={none}
                onValueChange={(next) => {
                  setPicked(next);
                  setNone(next === null);
                }}
              />
              {/* V1-9, L3: Add pressed at a place says so, as on phones. */}
              {sure !== undefined && (
                <p className="t-cap max-w-full truncate text-ink-2">
                  At {sure.name}
                </p>
              )}
            </div>
          ) : (
            // Over a photo, the form below says (and picks) where it goes, and
            // what it is: the kind isn't known here.
            <h2 className="t-title line-clamp-1 text-ink">
              {labelForm && !none ? "Add" : title}
            </h2>
          )}
        </header>
        <div
          role="tablist"
          aria-label="What to add"
          className="mx-6 grid grid-cols-3 rounded-md border border-edge-2"
        >
          {TABS.map(({ id, word }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => leaveForm(() => pickTab(id))}
              className={cn(
                // The board's segmented tabs: the current one in a `sel`
                // fill with a 1 px inset `ink` ring (the selection standard).
                "t-head min-h-11 rounded-md px-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                tab === id
                  ? "bg-sel font-semibold text-ink ring-1 ring-ink ring-inset"
                  : "text-ink-2 hover:bg-raised hover:text-ink",
              )}
            >
              {word}
            </button>
          ))}
        </div>
        <div
          className={cn(
            "flex min-h-0 flex-1 flex-col gap-4 px-6 pt-4 pb-6",
            // Over a run its photos scroll instead, and Done stays in view.
            !inRun && "overflow-y-auto",
          )}
        >
          {/* The label form has its own offline strip. */}
          {!online && !labelForm && (
            <p
              role="status"
              className="t-cap flex items-center gap-2 rounded-md bg-surface-1 px-3 py-2 text-ink-2"
            >
              <Offline aria-hidden className="size-5 text-ink" />
              <span className="t-head text-ink">Offline</span>
              <span>· photos wait here and send when you’re back</span>
            </p>
          )}
          <input
            ref={chooser}
            type="file"
            accept="image/*"
            multiple={tab === "label"}
            hidden
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              void takeFiles(files);
            }}
          />
          {inRun ? (
            <CaptureRun
              queue={queue}
              cellarName={current?.name ?? ""}
              onDone={() => onOpenChange(false)}
              onType={() => goImport("type")}
              className="flex-1"
            />
          ) : view === "drop" ? (
            <>
              {tab === "label" && isHolding && online && (
                <HeldPhotos
                  count={held.length}
                  failed={read.failed}
                  onRetry={read.retry}
                />
              )}
              <DropBody
                tab={tab}
                onFiles={(files) => void takeFiles(files)}
                onChoose={choose}
                onType={() => pressImport("type")}
                onPasteRecipe={() => {
                  // CAPTURE-8: as `goImport`, once the dialog's entry is off.
                  onOpenChange(false);
                  afterHistorySettles(() =>
                    navigate.push("/recipes/new?from=paste"),
                  );
                }}
                onWebcam={() => setView("cam")}
                onImport={() => pressImport("import")}
              />
            </>
          ) : view === "cam" ? (
            <WebcamCapture
              onCancel={back}
              onShot={(shot) => {
                setPhoto(shot);
                setTakenAt(new Date(clockNow()).toISOString());
                setView("photo");
                setRun((n) => n + 1);
              }}
            />
          ) : (
            <CameraStreamPool>
              {tab === "label" ? (
                <ItemOnboarding
                  key={run}
                  type="WINE"
                  chooseType
                  leading={
                    <button
                      ref={formClose}
                      type="button"
                      hidden
                      aria-label="Close the form"
                      onClick={() => afterForm.current()}
                    />
                  }
                  // Starts at the title's cellar; the form's title picks from
                  // here on (one picker). With none picked it is given no
                  // cellars, or it would fall back to the home one.
                  {...(none ? {} : { cellars: cellars ?? [] })}
                  {...(current === undefined
                    ? {}
                    : { cellarId: current.id, cellarName: current.name })}
                  {...(sure === undefined
                    ? {}
                    : { contextPlace: { id: sure.id, name: sure.name } })}
                  initialPhoto={photo ?? undefined}
                  initialPhotoTakenAt={takenAt ?? undefined}
                  onScanAsMenu={(shot) => {
                    setTab("menu");
                    setPhoto(shot ?? null);
                    setRun((n) => n + 1);
                  }}
                />
              ) : tab === "menu" ? (
                <MenuCapture
                  key={run}
                  {...(where.place === undefined ? {} : { place: where.place })}
                  initialPhoto={photo ?? undefined}
                  onAddItem={() => pickTab("label")}
                />
              ) : (
                <RecipeCapture key={run} initialPhoto={photo ?? undefined} />
              )}
            </CameraStreamPool>
          )}
        </div>
      </div>
    </ResponsiveDialog>
  );
}

/** R-565: photos picked before the cellar list has answered. */
function HeldPhotos({
  count,
  failed,
  onRetry,
}: {
  count: number;
  failed: boolean;
  onRetry: () => void;
}) {
  const waiting = `${count} photo${count > 1 ? "s are" : " is"} waiting`;
  return (
    <div
      data-slot="held-photos"
      role={failed ? "alert" : "status"}
      className="flex min-h-11 items-center justify-between gap-3 rounded-md bg-surface-1 px-3 py-2"
    >
      <p className="t-cap text-ink-2">
        {failed ? (
          <>
            <span className="t-head block text-ink">
              Couldn’t load your cellars
            </span>
            {waiting}
          </>
        ) : (
          `Loading your cellars. ${waiting}.`
        )}
      </p>
      {failed && (
        <Button variant="outline" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** The zone at rest, per tab (Add-desktop `add`, `add-menu`, `add-recipe`). */
function DropBody({
  tab,
  onFiles,
  onChoose,
  onType,
  onPasteRecipe,
  onWebcam,
  onImport,
}: {
  tab: AddTab;
  onFiles: (files: File[]) => void;
  onChoose: () => void;
  onType: () => void;
  onPasteRecipe: () => void;
  onWebcam: () => void;
  onImport: () => void;
}) {
  const words: Record<
    AddTab,
    { name: string; head: string; what: string; glyph: ReactNode }
  > = {
    label: {
      name: "Drop label photos here, or paste",
      head: "Drop label photos",
      what: "them",
      glyph: (
        <Upload aria-hidden className="size-12" strokeWidth={ICON_STROKE} />
      ),
    },
    menu: {
      name: "Drop a menu page here, or paste",
      head: "Drop a menu page",
      what: "it",
      glyph: (
        <Upload aria-hidden className="size-12" strokeWidth={ICON_STROKE} />
      ),
    },
    recipe: {
      name: "Drop a recipe photo here, or paste",
      head: "Drop a recipe photo",
      what: "it",
      glyph: (
        <Recipe aria-hidden className="size-12" strokeWidth={ICON_STROKE} />
      ),
    },
  };
  const w = words[tab];
  return (
    <>
      <DropZone
        accept={PHOTO_TYPES}
        onFiles={onFiles}
        name={w.name}
        label={(count) =>
          count > 1 ? `Drop ${count} photos` : "Drop the photo"
        }
      >
        <div className="flex flex-col items-center gap-2 px-6 py-8 text-center">
          <span className="mb-1 flex size-20 items-center justify-center rounded-full bg-raised text-ink-2">
            {w.glyph}
          </span>
          <p className="t-head text-ink">{w.head}</p>
          <p className="t-cap flex items-center gap-1.5 text-ink-2">
            or paste {w.what} <Kbd keys="⌘ V" />
          </p>
          <div
            className={cn(
              "mt-3 grid w-full max-w-[360px] grid-cols-1 gap-3",
              // R-494: Menu's one button is centred under its words.
              tab === "menu" ? "justify-items-center" : "sm:grid-cols-2",
            )}
          >
            <Button variant="outline" onClick={onChoose}>
              <Photo aria-hidden />
              {tab === "label" ? "Choose photos" : "Choose a photo"}
            </Button>
            {tab === "recipe" ? (
              <Button variant="outline" onClick={onPasteRecipe}>
                <Paste aria-hidden />
                Paste it
              </Button>
            ) : tab === "label" ? (
              <Button variant="outline" onClick={onType}>
                <Edit aria-hidden />
                Type it
              </Button>
            ) : null}
          </div>
        </div>
      </DropZone>
      {tab === "label" && (
        // A88 / O-4: ink navigation, outlined (the worded ghost's 3:1
        // edge), aligned with the zone's edges rather than hung past them.
        <div
          data-slot="add-dialog-links"
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <Button variant="ghost" onClick={onWebcam}>
            Use the webcam
            <ChevronRight aria-hidden className="size-4" />
          </Button>
          <Button variant="ghost" onClick={onImport}>
            Import a spreadsheet
            <ChevronRight aria-hidden className="size-4" />
          </Button>
        </div>
      )}
    </>
  );
}
