"use client";

import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { CORNER_NAMES, type Point, type Quad } from "@/lib/capture/page-quad";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";

/** How far an arrow key moves a corner, as a share of the photo. */
const KEY_STEP = 0.01;
const KEY_STEP_LARGE = 0.05;

type Rect = { x: number; y: number; width: number; height: number };

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Where an image of `natural` size sits inside `box` under `object-contain`. */
const containRect = (
  box: { width: number; height: number },
  natural: { width: number; height: number },
): Rect | null => {
  if (box.width === 0 || box.height === 0) return null;
  if (natural.width === 0 || natural.height === 0) return null;
  const scale = Math.min(
    box.width / natural.width,
    box.height / natural.height,
  );
  const width = natural.width * scale;
  const height = natural.height * scale;
  return {
    x: (box.width - width) / 2,
    y: (box.height - height) / 2,
    width,
    height,
  };
};

/**
 * The menu page found in the photo, framed: four corners the person can drag
 * (or move with the arrow keys) before "Use" flattens the page for the read.
 * "Use as is" sends the photo uncropped; Retake puts the camera back.
 *
 * Same frame as `CapturePhotoPreview`, but the photo is shown whole
 * (`object-contain`), since a corner outside the visible crop could not be
 * reached.
 */
export function PageFrame({
  photo,
  corners,
  onChange,
  onUse,
  onUseAsIs,
  onRetake,
  flattening,
}: {
  photo: string;
  /** In 0–1 of the photo, `Quad` order. */
  corners: Quad;
  onChange: (corners: Quad) => void;
  onUse: () => void;
  onUseAsIs: () => void;
  onRetake: () => void;
  /** "Use" is warping the page: the controls wait. */
  flattening: boolean;
}) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [dragging, setDragging] = useState<number | null>(null);

  useEffect(() => {
    const element = boxRef.current;
    if (element === null) return;
    const measure = () =>
      setBox({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const rect = containRect(box, natural);

  const move = useCallback(
    (index: number, to: Point) => {
      const next = corners.map((corner, at) =>
        at === index ? { x: clamp01(to.x), y: clamp01(to.y) } : corner,
      ) as unknown as Quad;
      onChange(next);
    },
    [corners, onChange],
  );

  const fromPointer = (event: PointerEvent<HTMLElement>): Point | null => {
    const element = boxRef.current;
    if (element === null || rect === null) return null;
    const bounds = element.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left - rect.x) / rect.width,
      y: (event.clientY - bounds.top - rect.y) / rect.height,
    };
  };

  const onKey = (index: number) => (event: KeyboardEvent<HTMLElement>) => {
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    const delta: Record<string, Point> = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    };
    const by = delta[event.key];
    if (by === undefined) return;
    event.preventDefault();
    const at = corners[index] as Point;
    move(index, { x: at.x + by.x, y: at.y + by.y });
  };

  const polygon = corners.map((p) => `${p.x},${p.y}`).join(" ");

  return (
    <div data-slot="page-frame" className="flex flex-col gap-3">
      <div
        ref={boxRef}
        className="keep-dark relative aspect-[3/4] max-h-[64dvh] w-full touch-none overflow-hidden bg-raised select-none md:rounded-lg"
      >
        {/* biome-ignore lint/performance/noImgElement: a local capture (data URL); nothing for /_next/image to optimise. */}
        <img
          src={photo}
          alt="Your menu, as snapped"
          className="size-full object-contain"
          draggable={false}
          onLoad={(event) =>
            setNatural({
              width: event.currentTarget.naturalWidth,
              height: event.currentTarget.naturalHeight,
            })
          }
        />
        {rect !== null && (
          <>
            <svg
              aria-hidden
              className="pointer-events-none absolute"
              // Runtime position: the photo's own box inside the frame.
              style={{
                left: rect.x,
                top: rect.y,
                width: rect.width,
                height: rect.height,
              }}
              viewBox="0 0 1 1"
              preserveAspectRatio="none"
            >
              <path
                className="fill-scrim"
                fillRule="evenodd"
                d={`M0,0 H1 V1 H0 Z M${corners
                  .map((p) => `${p.x},${p.y}`)
                  .join(" L")} Z`}
              />
              <polygon
                points={polygon}
                className="fill-none stroke-act-on-glass"
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            {corners.map((corner, index) => (
              <button
                // biome-ignore lint/suspicious/noArrayIndexKey: the four corners are fixed positions, never reordered.
                key={index}
                type="button"
                aria-label={`${CORNER_NAMES[index]} corner of the page. Drag, or use the arrow keys.`}
                disabled={flattening}
                className="absolute flex size-11 -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-on-glass"
                // Runtime position: the corner, in the photo's box.
                style={{
                  left: rect.x + corner.x * rect.width,
                  top: rect.y + corner.y * rect.height,
                }}
                onKeyDown={onKey(index)}
                onPointerDown={(event) => {
                  event.preventDefault();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  setDragging(index);
                  feedback("tick");
                }}
                onPointerMove={(event) => {
                  if (dragging !== index) return;
                  const to = fromPointer(event);
                  if (to !== null) move(index, to);
                }}
                onPointerUp={(event) => {
                  event.currentTarget.releasePointerCapture(event.pointerId);
                  setDragging(null);
                }}
                onPointerCancel={() => setDragging(null)}
              >
                <span
                  aria-hidden
                  className={cn(
                    "size-5 rounded-full border-2 border-act-on-glass bg-glass transition-transform duration-(--ca-dur-micro) motion-reduce:transition-none",
                    dragging === index && "scale-125",
                  )}
                />
              </button>
            ))}
          </>
        )}
        {/* The row lets a corner under it be dragged; only Retake takes the pointer. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-end p-3">
          <button
            type="button"
            disabled={flattening}
            onClick={() => {
              feedback("press");
              onRetake();
            }}
            className="t-head pointer-events-auto inline-flex min-h-11 items-center rounded-lg bg-glass px-4 text-on-glass outline-none transition-transform duration-(--ca-dur-micro) focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-on-glass active:scale-97 disabled:opacity-60 motion-reduce:active:scale-100"
          >
            Retake
          </button>
        </div>
      </div>
      <p className="text-center t-cap text-ink-2">
        Drag the corners to the edges of the menu. It&rsquo;s flattened so every
        line reads straight.
      </p>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          className="flex-1"
          onClick={onUseAsIs}
          disabled={flattening}
        >
          Use as is
        </Button>
        <Button className="flex-1" onClick={onUse} disabled={flattening}>
          {flattening ? <Spinner aria-hidden /> : null}
          Use
        </Button>
      </div>
    </div>
  );
}
