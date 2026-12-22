import type {
  Announcements,
  DragEndEvent,
  DragOverEvent,
  DragStartEvent,
} from "@dnd-kit/core";
import type { ComponentType, ReactNode } from "react";

/**
 * The three places the tier board meets drag and drop. `TierListView` draws
 * every board through these: the static parts below (no dnd-kit, for reading
 * and until the drag module arrives) or `DND_BOARD_PARTS` in
 * `TierBoardDnd.tsx`, loaded on demand for an owner.
 */
export type RowHandle = {
  ref: (element: HTMLElement | null) => void;
  /** dnd-kit's attributes and listeners, spread on the handle. */
  props: Record<string, unknown>;
};

export type BoardParts = {
  Board: ComponentType<{
    id: string;
    overlay: ReactNode;
    onDragStart: (event: DragStartEvent) => void;
    onDragOver: (event: DragOverEvent) => void;
    onDragEnd: (event: DragEndEvent) => void;
    onDragCancel: () => void;
    /** What a screen reader hears of a drag: names and ranks, never ids. */
    announcements: Announcements;
    /** The band index is drawn: rows may drag sideways, onto a band there. */
    toIndex: boolean;
    children: ReactNode;
  }>;
  BandList: ComponentType<{
    band: number;
    itemIds: string[];
    children: ReactNode;
  }>;
  RowShell: ComponentType<RowShellProps>;
  /** LISTS-5: a band in the index beside the rows, where a row may drop. */
  IndexBand: ComponentType<{ band: number; children: ReactNode }>;
};

/** The index's drop target for a band; `band-<n>` is the list's own. */
export const indexBandId = (band: number): string => `index-${band}`;
export const isIndexBand = (id: string | number): boolean =>
  String(id).startsWith("index-");

/** A row's outer box; `handle` is null where the row cannot be dragged. */
export type RowShellProps = {
  id: string;
  children: (handle: RowHandle | null) => ReactNode;
};

export const STATIC_BOARD_PARTS: BoardParts = {
  Board: ({ children }) => <>{children}</>,
  BandList: ({ children }) => (
    <div className="flex flex-col gap-2">{children}</div>
  ),
  RowShell: ({ children }) => <div>{children(null)}</div>,
  IndexBand: ({ children }) => <>{children}</>,
};
