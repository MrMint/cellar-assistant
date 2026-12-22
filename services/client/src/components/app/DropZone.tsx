"use client";

import {
  type DragEvent as ReactDragEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { photosOnly } from "@/components/capture/batch/photos-only";
import { cn } from "@/lib/utils";
import { type AppIcon, Upload as DropGlyph, ICON_STROKE } from "./icons";

/**
 * MC-drop (L3): the board's drop target (Add-desktop `add-drag`,
 * `bulk-drop`; Home-desktop `home-drop`). While a drag of an accepted file
 * is over its scope it lights; a drop hands `onFiles` only the accepted
 * files. No upload logic lives here. H-42: a zone that takes only photos also
 * catches a file that isn't one and says so, so the browser never opens it.
 *
 * - `scope="self"` (the default) draws the zone in place: the dashed
 *   `edge-2` box at rest, holding `children`, then the `act-ink` edge on the
 *   raised surface with the glyph disc and `label` while a drag is over it.
 * - `scope="window"` takes a drag anywhere in the window and draws nothing
 *   until one arrives; then the content column (beside the rail) becomes the
 *   zone on the scrim, with `label` and `detail` ("Into Home Cellar").
 */
export type DropZoneProps = {
  /** MIME types (`image/*`, `text/csv`) or extensions (`.csv`). */
  accept: readonly string[];
  onFiles: (files: File[]) => void;
  /** The lit heading: "Drop photos", or one that counts the drag. */
  label: string | ((count: number) => string);
  scope?: "window" | "self";
  /** A line under the lit heading (`home-drop`'s cellar). */
  detail?: ReactNode;
  /** The zone at rest (self scope): its own words and buttons. */
  children?: ReactNode;
  className?: string;
  /** The zone's accessible name (self scope): "Drop label photos here, or paste". */
  name?: string;
  /** Draws the zone lit for this many files with no drag (the kit gallery). */
  lit?: number;
  /** The disc's glyph: upload by default; `home-drop` draws the camera. */
  glyph?: AppIcon;
};

/** Whether a MIME type is one `accept` names (`image/*` covers `image/png`). */
export function acceptsType(type: string, accept: readonly string[]): boolean {
  const mime = type.toLowerCase();
  if (mime === "") return false;
  return accept.some((rule) => {
    const want = rule.toLowerCase();
    if (want.startsWith(".")) return false;
    if (want.endsWith("/*")) return mime.startsWith(want.slice(0, -1));
    return mime === want;
  });
}

/** Whether a file is one `accept` names, by type or by extension. */
export function acceptsFile(
  file: { name: string; type: string },
  accept: readonly string[],
): boolean {
  const name = file.name.toLowerCase();
  return (
    acceptsType(file.type, accept) ||
    accept.some(
      (rule) => rule.startsWith(".") && name.endsWith(rule.toLowerCase()),
    )
  );
}

type DragItems = Pick<DataTransfer, "types"> & {
  items?: ArrayLike<{ kind: string; type: string }>;
};

/**
 * How many dragged files `accept` would take. A drag shows types, not
 * names, so a file with no type counts when `accept` names an extension
 * (the drop filters it by name).
 */
export function acceptedDragCount(
  data: DragItems | null,
  accept: readonly string[],
): number {
  if (data === null || !carriesFiles(data)) return 0;
  const byName = accept.some((rule) => rule.startsWith("."));
  const items = Array.from(data.items ?? []).filter((i) => i.kind === "file");
  // Some browsers hide the items until the drop: the drag still counts.
  if (items.length === 0) return 1;
  return items.filter(
    (item) =>
      acceptsType(item.type, accept) ||
      acceptsByExtensionType(item.type, accept) ||
      (byName && item.type === ""),
  ).length;
}

/** `.csv` also takes a `text/csv` drag, whose name is not visible yet. */
const EXTENSION_TYPES: Record<string, readonly string[]> = {
  ".csv": ["text/csv", "application/vnd.ms-excel"],
  ".tsv": ["text/tab-separated-values"],
  ".xlsx": [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ],
  ".pdf": ["application/pdf"],
};

const acceptsByExtensionType = (
  type: string,
  accept: readonly string[],
): boolean =>
  accept.some((rule) =>
    (EXTENSION_TYPES[rule.toLowerCase()] ?? []).includes(type.toLowerCase()),
  );

const carriesFiles = (data: DragItems | null): boolean =>
  data !== null && Array.from(data.types).includes("Files");

/** Whether the zone handles this drop: files it takes, or (photos) any file. */
const catches = (data: DragItems | null, accept: readonly string[]): boolean =>
  acceptedDragCount(data, accept) > 0 ||
  (accept.every((rule) => rule.startsWith("image/")) && carriesFiles(data));

type DragLike = {
  dataTransfer: DataTransfer | null;
  preventDefault: () => void;
};

/**
 * The drag state of a scope: `count` accepted files over it (0 when none),
 * and the handlers to put on it. Enter and leave are counted, since a drag
 * crossing a child leaves the parent first.
 */
function useDrop(accept: readonly string[], onFiles: (files: File[]) => void) {
  const [count, setCount] = useState(0);
  const depth = useRef(0);
  const latest = useRef({ accept, onFiles });
  latest.current = { accept, onFiles };

  const enter = (event: DragLike) => {
    const n = acceptedDragCount(event.dataTransfer, latest.current.accept);
    if (n === 0) return;
    event.preventDefault();
    depth.current += 1;
    setCount(n);
  };
  const over = (event: DragLike) => {
    if (!catches(event.dataTransfer, latest.current.accept)) return;
    // Without this the browser opens the file instead of dropping it here.
    event.preventDefault();
    if (event.dataTransfer !== null) event.dataTransfer.dropEffect = "copy";
  };
  const leave = () => {
    if (depth.current === 0) return;
    depth.current -= 1;
    if (depth.current === 0) setCount(0);
  };
  const drop = (event: DragLike) => {
    const { accept } = latest.current;
    const wasLit = depth.current > 0;
    depth.current = 0;
    setCount(0);
    if (!wasLit && !catches(event.dataTransfer, accept)) return;
    event.preventDefault();
    const dropped = Array.from(event.dataTransfer?.files ?? []);
    const photos = accept.every((rule) => rule.startsWith("image/"));
    const files = (photos ? photosOnly(dropped) : dropped).filter((file) =>
      acceptsFile(file, accept),
    );
    if (files.length > 0) latest.current.onFiles(files);
  };
  /** Forget a drag the scope stood down for. */
  const reset = () => {
    depth.current = 0;
    setCount(0);
  };
  return { count, enter, over, leave, drop, reset };
}

/** A self-scope zone, which takes its own drops. */
const SELF_ZONE = '[data-slot="drop-zone"][data-scope="self"]';
/** An open dialog (the Add dialog, a sheet, a popover): it owns the drag. */
const OPEN_DIALOG = '[role="dialog"], [role="alertdialog"]';

const inSelfZone = (event: Event): boolean =>
  event.target instanceof Element && event.target.closest(SELF_ZONE) !== null;

/**
 * F-16 (C-add-1): the window zone stands down for a drag over a zone of
 * its own (the Add dialog's, "Drop more"), or while a dialog is open, so a
 * drop is read once, by the zone it landed on, and the window's overlay
 * never covers the dialog.
 */
const windowStandsDown = (event: Event): boolean =>
  inSelfZone(event) ||
  (typeof document !== "undefined" &&
    document.querySelector(OPEN_DIALOG) !== null);

const labelFor = (label: DropZoneProps["label"], count: number): string =>
  typeof label === "function" ? label(count) : label;

/** The 96 disc with the drop glyph (`.edisc`). */
function DropDisc({
  lit,
  glyph: Glyph = DropGlyph,
}: {
  lit: boolean;
  glyph?: AppIcon;
}) {
  return (
    <span
      aria-hidden
      data-slot="drop-disc"
      className={cn(
        "flex size-24 items-center justify-center rounded-full",
        lit ? "bg-sel text-act-ink" : "bg-card text-glyph",
      )}
    >
      <Glyph className="size-12" strokeWidth={ICON_STROKE} />
    </span>
  );
}

export function DropZone({
  accept,
  onFiles,
  label,
  scope = "self",
  detail,
  children,
  className,
  lit: shownLit,
  name,
  glyph,
}: DropZoneProps) {
  const drop = useDrop(accept, onFiles);
  const count = shownLit ?? drop.count;
  const lit = count > 0;

  useEffect(() => {
    if (scope !== "window") return;
    const enter = (e: DragEvent) => {
      if (windowStandsDown(e)) drop.reset();
      else drop.enter(e);
    };
    const over = (e: DragEvent) => {
      if (inSelfZone(e)) return;
      if (!windowStandsDown(e)) {
        drop.over(e);
        return;
      }
      // Over a dialog but off its zone: no drop here, and the browser must
      // not open the file in place of the app.
      if (!catches(e.dataTransfer, accept)) return;
      e.preventDefault();
      if (e.dataTransfer !== null) e.dataTransfer.dropEffect = "none";
    };
    // Leaving a zone of its own was never counted (its enter stood down).
    const leave = (e: DragEvent) => {
      if (!inSelfZone(e)) drop.leave();
    };
    const land = (e: DragEvent) => {
      if (!windowStandsDown(e)) {
        drop.drop(e);
        return;
      }
      drop.reset();
      if (!inSelfZone(e) && catches(e.dataTransfer, accept)) {
        e.preventDefault();
      }
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", land);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", land);
    };
  });

  if (scope === "window") {
    if (!lit) return null;
    return (
      <div
        data-slot="drop-zone"
        data-scope="window"
        data-lit=""
        className={cn(
          "pointer-events-none fixed inset-0 z-50 bg-scrim p-6 md:left-22",
          className,
        )}
      >
        <div
          role="status"
          className="flex h-full flex-col items-center justify-center rounded-2xl border-2 border-dash border-dashed bg-background/90 text-center"
        >
          <DropDisc lit={false} glyph={glyph} />
          <p className="t-title mt-5 font-light text-ink">
            {labelFor(label, count)}
          </p>
          {detail !== undefined && (
            <div className="t-body mt-3 flex h-9 items-center gap-1.5 rounded-md bg-card px-3 text-ink">
              {detail}
            </div>
          )}
        </div>
      </div>
    );
  }

  const handlers = {
    onDragEnter: (e: ReactDragEvent) => drop.enter(e),
    onDragOver: (e: ReactDragEvent) => drop.over(e),
    onDragLeave: () => drop.leave(),
    onDrop: (e: ReactDragEvent) => drop.drop(e),
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a drop target, not a form's fieldset; the boards name it as a group ("Drop label photos here, or paste").
    <div
      role="group"
      aria-label={name ?? labelFor(label, 1)}
      data-slot="drop-zone"
      data-scope="self"
      data-lit={lit ? "" : undefined}
      {...handlers}
      className={cn(
        "flex min-h-75 flex-col items-center justify-center gap-3 rounded-lg border-[1.5px] border-edge-2 border-dashed p-6 text-center",
        lit && "border-2 border-act-ink border-solid bg-raised",
        className,
      )}
    >
      {lit ? (
        <>
          <DropDisc lit glyph={glyph} />
          <p className="t-quote text-ink" aria-live="polite">
            {labelFor(label, count)}
          </p>
        </>
      ) : (
        children
      )}
    </div>
  );
}
