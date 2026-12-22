"use client";

/**
 * The tier board's dnd-kit half: the drag context, a band's sortable list and
 * a row's sortable shell. `TierListView` draws a static board from the same
 * parts (`STATIC_BOARD_PARTS`) and loads this module only for an owner, so
 * dnd-kit is never on a tier list's first load (perf-1202 P6) and a reader
 * never fetches it at all.
 */

import {
  type Announcements,
  type CollisionDetection,
  closestCenter,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDndContext,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { CSSProperties, ReactNode } from "react";
import { gesture } from "@/lib/motion";
import {
  type BoardParts,
  indexBandId,
  isIndexBand,
  type RowShellProps,
} from "./board-parts";

const VERTICAL_MODIFIERS = [restrictToVerticalAxis];

/**
 * LISTS-5: a pointer over a band in the index means that band; anywhere else
 * the nearest row or band list, as before. The index is sticky, so its
 * bands are measured now, not where they were when the drag began. The
 * dragged row itself keeps to its column (the modifier below moves only what
 * is drawn, not the pointer), so it never covers the band aimed at.
 */
export const boardCollisions: CollisionDetection = (args) => {
  const { droppableContainers, pointerCoordinates: at } = args;
  const over = droppableContainers.find((container) => {
    if (at === null || container.disabled || !isIndexBand(container.id))
      return false;
    const box = container.node.current?.getBoundingClientRect();
    return (
      box !== undefined &&
      at.x >= box.left &&
      at.x <= box.right &&
      at.y >= box.top &&
      at.y <= box.bottom
    );
  });
  if (over !== undefined) return [{ id: over.id }];
  return closestCenter({
    ...args,
    droppableContainers: droppableContainers.filter(
      (container) => !isIndexBand(container.id),
    ),
  });
};

function DndBoard({
  id,
  overlay,
  onDragStart,
  onDragOver,
  onDragEnd,
  onDragCancel,
  announcements,
  children,
}: {
  id: string;
  overlay: ReactNode;
  onDragStart: (event: DragStartEvent) => void;
  onDragOver: (event: DragOverEvent) => void;
  onDragEnd: (event: DragEndEvent) => void;
  onDragCancel: () => void;
  announcements: Announcements;
  children: ReactNode;
}) {
  // A mouse drags at once, past the claim distance; a finger arms after a
  // 250 ms hold within the tap slop (SPEC 18). Mouse + Touch, never Pointer +
  // Touch: PointerSensor also hears touches, so that pair could both start on
  // one iPhone touch (touch audit 8), and one PointerSensor with the hold
  // delay would make a desktop drag wait 250 ms. The handle is `touch-none`,
  // so iOS never claims the hold for a scroll.
  const mouseSensor = useSensor(MouseSensor, {
    activationConstraint: { distance: gesture.slopPx },
  });
  const touchSensor = useSensor(TouchSensor, {
    activationConstraint: { delay: gesture.armMs, tolerance: gesture.slopPx },
  });
  const keyboardSensor = useSensor(KeyboardSensor, {
    coordinateGetter: sortableKeyboardCoordinates,
  });
  const sensors = useSensors(mouseSensor, touchSensor, keyboardSensor);

  return (
    <DndContext
      id={id}
      sensors={sensors}
      collisionDetection={boardCollisions}
      modifiers={VERTICAL_MODIFIERS}
      accessibility={{ announcements }}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={onDragCancel}
    >
      {children}
      <DragOverlay>{overlay}</DragOverlay>
    </DndContext>
  );
}

function SortableBandList({
  band,
  itemIds,
  children,
}: {
  band: number;
  itemIds: string[];
  children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: `band-${band}` });
  return (
    <div ref={setNodeRef} className="flex flex-col gap-2">
      <SortableContext
        id={`band-${band}`}
        items={itemIds}
        strategy={verticalListSortingStrategy}
      >
        {children}
      </SortableContext>
    </div>
  );
}

function SortableRowShell({ id, children }: RowShellProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  // Every drag frame changes these: an inline style, not a class.
  const dragStyle: CSSProperties = {
    transform: CSS.Transform.toString(transform) ?? undefined,
    transition: transition ?? undefined,
    opacity: isDragging ? 0.3 : 1,
  };

  return (
    <div ref={setNodeRef} style={dragStyle}>
      {children({
        ref: setActivatorNodeRef,
        props: { ...attributes, ...listeners },
      })}
    </div>
  );
}

function DroppableIndexBand({
  band,
  children,
}: {
  band: number;
  children: ReactNode;
}) {
  // The arrow keys walk the rows; only a pointer reaches the index.
  const { activatorEvent } = useDndContext();
  const { setNodeRef } = useDroppable({
    id: indexBandId(band),
    disabled: activatorEvent?.type === "keydown",
  });
  return (
    <div ref={setNodeRef} className="max-lg:shrink-0">
      {children}
    </div>
  );
}

export const DND_BOARD_PARTS: BoardParts = {
  Board: DndBoard,
  BandList: SortableBandList,
  RowShell: SortableRowShell,
  IndexBand: DroppableIndexBand,
};
