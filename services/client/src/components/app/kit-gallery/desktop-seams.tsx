"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { DropZone } from "../DropZone";
import { ICON_STROKE, More, Photo, Write } from "../icons";
import { notify } from "../notify";
import { DesktopPane } from "../overlays/DesktopPane";
import { GlassDisc } from "../overlays/GlassDisc";
import { useListSelection } from "../overlays/list-selection";

// Demo-seed names (services/actors/scripts/demo-seed-data.ts), never real data.
const ROWS = [
  { id: "w_ridge", title: "Ridge Lytton Springs", meta: "Red · Zinfandel" },
  { id: "w_muga", title: "Muga Reserva Rioja", meta: "Red · Tempranillo" },
  {
    id: "w_cloudy",
    title: "Cloudy Bay Sauvignon Blanc",
    meta: "White · Sauvignon Blanc",
  },
  { id: "b_pliny", title: "Pliny the Elder", meta: "Beer · Double IPA" },
] as const;
type Row = (typeof ROWS)[number];

const IMAGES = ["image/*"];
const photosLabel = (n: number) =>
  n === 1 ? "Drop 1 photo" : `Drop ${n} photos`;

/** Add-desktop `add`'s zone at rest: its words and its two buttons. */
function RestingZone() {
  return (
    <>
      <p className="t-quote font-light text-ink">Drop label photos</p>
      <p className="t-cap text-ink-2">or paste them ⌘ V</p>
      <div className="mt-2 flex gap-3">
        <Button variant="outline">
          <Photo aria-hidden strokeWidth={ICON_STROKE} />
          Choose photos
        </Button>
        <Button variant="outline">
          <Write aria-hidden strokeWidth={ICON_STROKE} />
          Type it
        </Button>
      </div>
    </>
  );
}

/**
 * MC-drop in the gallery: the zone at rest, the zone lit as Add-desktop
 * `add-drag` draws it, and a live one that takes a real drag.
 */
export function DropZoneGallery() {
  const take = (files: File[]) =>
    notify(`${files.length} ${files.length === 1 ? "photo" : "photos"} taken`);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <DropZone
        accept={IMAGES}
        label={photosLabel}
        name="Drop label photos here, or paste"
        onFiles={take}
      >
        <RestingZone />
      </DropZone>
      <DropZone accept={IMAGES} label={photosLabel} onFiles={take} lit={6} />
    </div>
  );
}

/**
 * MC-sel in the gallery: a list wired to `useListSelection` beside the 440
 * `DesktopPane`. J/K move, Enter opens the pane, Esc closes it, then clears
 * the selection; the pane's Previous/Next discs step the list.
 */
export function ListSelectionGallery() {
  const sel = useListSelection<Row>({
    items: ROWS,
    getId: (row) => row.id,
    onOpenPage: (row) => notify(`Would open ${row.title}`),
  });
  const { openPane } = sel;
  // The gallery shows the pane open, as kit-desktop draws it.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (shown) return;
    setShown(true);
    openPane(ROWS[0].id);
  }, [shown, openPane]);
  const row = sel.selected;

  return (
    <div className="flex h-160 overflow-hidden rounded-md bg-background">
      <ul
        aria-label="Bottles"
        className="flex min-w-0 flex-1 flex-col gap-1 overflow-y-auto p-3"
      >
        {ROWS.map((item) => {
          const props = sel.rowProps(item.id);
          return (
            <li key={item.id}>
              <button
                type="button"
                ref={props.ref}
                aria-pressed={props["aria-selected"]}
                data-selected={props["data-selected"]}
                onClick={props.onClick}
                className={cn(
                  "flex min-h-14 w-full flex-col items-start justify-center rounded-md px-3 text-left hover:bg-raised",
                  props["aria-selected"] && "bg-sel ring-1 ring-ink ring-inset",
                )}
              >
                <span className="t-body text-ink">{item.title}</span>
                <span className="t-cap text-ink-2">{item.meta}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <DesktopPane
        open={sel.paneOpen}
        onClose={sel.closePane}
        title={row?.title ?? ""}
        onPrevious={sel.previous}
        onNext={sel.next}
        onExpand={() => row !== undefined && notify(`Would open ${row.title}`)}
        more={
          <GlassDisc aria-label="More actions">
            <More aria-hidden />
          </GlassDisc>
        }
      >
        <p className="t-title">{row?.title}</p>
        <p className="t-body text-ink-2">{row?.meta}</p>
      </DesktopPane>
    </div>
  );
}
