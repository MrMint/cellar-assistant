"use client";

import { motion } from "motion/react";
import { type ReactNode, useRef, useState } from "react";

import {
  RATING_STARS,
  RATING_STEP,
  ratingOptionName,
  ratingSummary,
  starFractions,
} from "@/components/common/rating/rating";
import { useStarRatingInput } from "@/components/common/rating/useStarRatingInput";
import { Button } from "@/components/ui/button";
import { feedback, HapticOverlay } from "@/lib/feedback";
import { spring, staggerDelay } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { formatKitScore, StarGlyph } from "./parts/Stars";

export type RatingInputProps = {
  value: number | null | undefined;
  onChange: (value: number) => void;
  /** Clears the rating; when given, "Clear rating" is the row's `action` beside a value. */
  onClear?: () => void;
  disabled?: boolean;
  /** The group's accessible name. */
  label?: string;
  /**
   * A button at the row's right end (the check-in sheet's Clear, R-493), in
   * place of Clear rating. With either, the score is drawn small, and not
   * under 390 px, so the row stays one line.
   */
  action?: ReactNode;
  className?: string;
};

/**
 * The N30 half-star rating input, in the kit (KIT § 2 "Stars"): the owner's
 * gold over glyph outlines, the score in t-score beside them, a tick per
 * star (felt on an iPhone through each star's `HapticOverlay`), and on a
 * tap the filled stars pop in turn (SPEC § Movements 11; under reduced
 * motion the values change only). All behaviour is ux/rating's `useStarRatingInput`: ten
 * native radios named "3.5 stars, Good+", 44 pt star targets, tap a star for
 * that many and again for the half below, slide sideways across the stars
 * (finger or mouse) to sweep the value half a star at a time with a tick per
 * step, arrows by halves, Home/End, and no commit on hover. The row is
 * `touch-action: pan-y` (never `none`), so a vertical swipe over the stars
 * still scrolls the page and sets nothing, and `data-vaul-no-drag` so a
 * sideways sweep inside a sheet does not move the sheet.
 *
 * No prose under the stars (ITM-71, the boards): the stars and the score say
 * it, and each radio's name carries the word ("3.5 stars, Good+").
 */
export function RatingInput({
  value,
  onChange,
  onClear,
  disabled = false,
  label = "Your score",
  action,
  className,
}: RatingInputProps) {
  const {
    name,
    current,
    radioRef,
    onKeyDown,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    dragging,
    onStarClick,
    onRadioChange,
    clear,
  } = useStarRatingInput({
    value,
    onChange: (next) => {
      // A drag already ticked on reaching this value; the release only pops.
      if (lastTick.current !== next) feedback("tick");
      lastTick.current = null;
      setPops((n) => n + 1);
      onChange(next);
    },
    onPreview: (next) => {
      lastTick.current = next;
      feedback("tick");
    },
    onClear,
    disabled,
  });
  /* The value the last drag tick was for, so its release does not tick twice. */
  const lastTick = useRef<number | null>(null);
  /* Each commit the person makes pops the filled stars once (0: none yet). */
  const [pops, setPops] = useState(0);
  const fractions = starFractions(current);
  const oneLine = action !== undefined || onClear !== undefined;
  const end =
    action ??
    (onClear !== undefined && current !== null ? (
      // R-581: "Clear" on a phone, where the stars leave no room for both.
      <Button
        variant="quiet-muted"
        aria-label="Clear rating"
        className="max-[429px]:w-15 max-[429px]:px-1"
        onClick={clear}
        disabled={disabled}
      >
        Clear<span className="max-[429px]:hidden"> rating</span>
      </Button>
    ) : null);

  return (
    <div
      data-slot="rating-input"
      data-disabled={disabled ? "" : undefined}
      className={cn(
        "flex max-w-full flex-wrap items-center gap-y-1",
        oneLine ? "gap-x-2" : "gap-x-3",
        disabled && "opacity-40",
        className,
      )}
    >
      <div
        role="radiogroup"
        aria-label={label}
        aria-disabled={disabled || undefined}
        data-vaul-no-drag=""
        data-dragging={dragging ? "" : undefined}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        // The stars grow with the text, and give that back where five of them
        // would run off the row (H-190). They never wrap: a sweep reads the
        // rating off the row's width.
        className="touch-none-select inline-flex min-w-0 max-w-full touch-pan-y"
      >
        {RATING_STARS.map((star, i) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard path is the two radios inside, handled on the group.
          // biome-ignore lint/a11y/noStaticElementInteractions: a pointer target only; the radios inside carry the semantics.
          <span
            key={star}
            data-star={star}
            onClick={onStarClick(star)}
            className={cn(
              "touch-none-select relative inline-flex size-11 min-w-[44px] items-center justify-center rounded-md has-[input:focus-visible]:ring-[3px] has-[input:focus-visible]:ring-ring/50",
              disabled ? "cursor-default" : "cursor-pointer",
            )}
          >
            <motion.span
              key={(fractions[i] ?? 0) > 0 ? pops : 0}
              className="inline-flex max-w-full"
              initial={
                pops > 0 && (fractions[i] ?? 0) > 0 ? { scale: 0.6 } : false
              }
              animate={{ scale: 1 }}
              transition={{ ...spring.celebrate, delay: staggerDelay(i) }}
            >
              <StarGlyph
                fraction={fractions[i] ?? 0}
                className="size-10 max-w-full"
                fillClass="text-gold"
              />
            </motion.span>
            {[star - RATING_STEP, star].map((v) => (
              <input
                key={v}
                ref={radioRef(v)}
                className="sr-only"
                type="radio"
                name={name}
                value={v}
                checked={current === v}
                disabled={disabled}
                aria-label={ratingOptionName(v)}
                onChange={onRadioChange}
              />
            ))}
            {!disabled && <HapticOverlay />}
          </span>
        ))}
      </div>
      {current !== null && (
        <span
          data-slot="rating-score"
          className={cn(
            "tabular text-ink",
            oneLine ? "t-title max-[389px]:hidden" : "t-score",
          )}
        >
          {formatKitScore(current)}
        </span>
      )}
      {end && <div className="ml-auto flex">{end}</div>}
    </div>
  );
}

/**
 * A read-only row of stars in ink-2 (reviews: anyone's, so never gold): one
 * image named "Rated 3.5 out of 5". The owner's own are `parts/Stars`.
 */
export function RatingDisplay({
  value,
  size = "sm",
  className,
}: {
  value: number | null | undefined;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <span
      role="img"
      aria-label={ratingSummary(value)}
      data-slot="rating-display"
      className={cn("inline-flex gap-0.5 align-middle", className)}
    >
      {starFractions(value).map((fraction, i) => (
        <StarGlyph
          // biome-ignore lint/suspicious/noArrayIndexKey: five fixed positions.
          key={i}
          fraction={fraction}
          className={size === "sm" ? "size-4" : "size-5"}
          fillClass="text-ink-2"
        />
      ))}
    </span>
  );
}
