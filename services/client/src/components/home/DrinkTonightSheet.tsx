"use client";

import { useEffect, useRef } from "react";
import { BottomSheet } from "@/components/app/BottomSheet";
import { EmptyState } from "@/components/app/EmptyState";
import { ICON_STROKE } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { ShellBlocks } from "@/components/app/LoadingShell";
import { CellarTile } from "@/components/app/parts/CellarTile";
import {
  ResponsiveDialog,
  useHeldDesktop,
} from "@/components/app/ResponsiveDialog";
import { itemTypeTokens } from "@/components/app/TypeChip";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ALL_BOTTLES_HREF } from "@/lib/links";
import { gesture } from "@/lib/motion";
import { cn } from "@/lib/utils";
import {
  makerUnlessNamed,
  type TonightBottle,
  type TonightScope,
} from "./drink-tonight";
import { PressLink } from "./PressLink";
import type { useTonight } from "./useTonight";

const TITLE = "Drink tonight";

/**
 * Drink tonight's sheet (Drink-tonight `three` to `done`), and from `md` the
 * dialog (`desktop`): up to three drinks, each with why in words, Drink this
 * and Not tonight. Drink this and the card itself go to the bottle's page with
 * the pour in view; nothing is written until a tap there. "Not tonight" says
 * so under the title, with Undo, and covers nothing.
 */
export function DrinkTonightSheet({
  tonight,
}: {
  tonight: ReturnType<typeof useTonight>;
}) {
  const { open, setOpen, picks, scope, undoable, waiting } = tonight;
  const desktop = useHeldDesktop(open);
  const body = useRef<HTMLDivElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const skippedAt = useRef(Number.NEGATIVE_INFINITY);

  // The button tapped can go with its card (nothing left to put there, or
  // Undo itself): focus stays in the sheet, on what undoes it, or the first.
  // biome-ignore lint/correctness/useExhaustiveDependencies: after each change of picks.
  useEffect(() => {
    const at = document.activeElement;
    if (!open || body.current === null) return;
    if (at !== null && at !== document.body) return;
    (
      undoButton.current ?? body.current.querySelector<HTMLElement>("a, button")
    )?.focus({ preventScroll: true });
  }, [picks, undoable]);

  // Always there, so its words are heard as they change and move nothing.
  const status = (
    <span role="status" className="t-cap block min-h-5 truncate">
      {/* R-496: with nothing left, the cellar is still named. */}
      {[
        undoable && picks.length > 0 ? null : scope.name,
        undoable ? "Skipped until tomorrow" : null,
      ]
        .filter(Boolean)
        .join(" · ")}
    </span>
  );
  const undo = undoable && (
    <Button
      ref={undoButton}
      variant="outline"
      onClick={() => {
        // A skip right after Undo is meant: it is no second tap.
        skippedAt.current = Number.NEGATIVE_INFINITY;
        tonight.undo();
      }}
    >
      Undo
    </Button>
  );
  // The next drink lands under the same thumb: a quick second tap there was
  // meant for the last one.
  const skip = (bottle: TonightBottle) => {
    const at = performance.now();
    if (at - skippedAt.current < gesture.holdMs) return;
    skippedAt.current = at;
    tonight.skip(bottle);
  };

  const content = (
    <div ref={body} data-slot="drink-tonight">
      {waiting ? (
        <PicksLoading desktop={desktop} />
      ) : picks.length === 0 ? (
        <NothingElse tonight={tonight} />
      ) : (
        <ul
          className={cn(
            "m-0 list-none p-0",
            // R-496: three cards fit a 390 × 844 phone.
            desktop ? "grid grid-cols-3 gap-4" : "flex flex-col gap-2",
          )}
        >
          {picks.map((bottle, slot) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a slot keeps its buttons, and the focus on them, as the drink in it changes.
            <li key={slot} className="min-w-0">
              <PickCard
                bottle={bottle}
                scope={scope}
                desktop={desktop}
                onSkip={() => skip(bottle)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  if (!desktop) {
    return (
      <BottomSheet
        open={open}
        onOpenChange={setOpen}
        title={TITLE}
        description={status}
        headerAction={undo || <span className="h-11" />}
      >
        {content}
      </BottomSheet>
    );
  }
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={setOpen}
      title={TITLE}
      description={status}
      className="gap-1 sm:max-w-[776px]"
    >
      {/* At the head's right, beside Close, as the sheet draws it. */}
      {undo && <div className="absolute top-4 right-16">{undo}</div>}
      {content}
    </ResponsiveDialog>
  );
}

/**
 * One drink: its tile, why, and the two buttons. The whole card is the link,
 * and the buttons lie above it. The tile's third line is its cellar, so a name
 * that leaves its maker out says it beside the style; with one cellar in play
 * the line is the place in it, or the maker.
 */
function PickCard({
  bottle,
  scope,
  desktop,
  onSkip,
}: {
  bottle: TonightBottle;
  scope: TonightScope;
  desktop: boolean;
  onSkip: () => void;
}) {
  const Glyph = itemTypeTokens[bottle.type].glyph;
  const maker = scope.single
    ? null
    : makerUnlessNamed(bottle.name, bottle.maker);
  return (
    <article
      data-slot="tonight-pick"
      className={cn(
        "relative",
        desktop
          ? "flex h-full flex-col gap-2"
          : // Side by side; in larger text the words go under the tile.
            "flex flex-wrap overflow-hidden rounded-md bg-background",
      )}
    >
      <CellarTile
        key={bottle.itemId}
        name={bottle.name}
        year={bottle.year}
        style={[bottle.style, maker].filter(Boolean).join(" · ")}
        maker={
          scope.single ? (bottle.location ?? bottle.maker) : bottle.cellarName
        }
        photoUrl={bottle.photoUrl}
        photoPlaceholder={bottle.placeholder}
        plate={
          <span
            aria-hidden
            className={cn(
              "absolute inset-x-0 top-0 flex items-center justify-center",
              desktop ? "h-3/5" : "h-[52%]",
            )}
          >
            <Glyph
              strokeWidth={ICON_STROKE}
              className={cn("text-glyph", desktop ? "size-16" : "size-13")}
            />
          </span>
        }
        rating={bottle.rating}
        badge={bottle.badge}
        className={cn(
          "flex animate-in flex-col fade-in-0 duration-(--ca-dur-medium) *:data-[slot=cellar-tile-face]:aspect-auto *:data-[slot=cellar-tile-face]:flex-1",
          desktop ? "min-h-75" : "min-h-50 flex-[173_1_9rem] rounded-none",
        )}
      />
      <PressLink
        href={bottle.href}
        overlay
        aria-label={`${bottle.name}, ${bottle.why}`}
        // Out of the flow: in it, the link would take a place of its own.
        className="absolute inset-0 rounded-md"
      />
      <div
        className={cn(
          "flex min-w-0 flex-col gap-2",
          desktop
            ? "flex-1"
            : "flex-[169_1_8.5rem] py-3 pr-3 pl-3 min-[375px]:pl-4",
        )}
      >
        <p
          key={bottle.itemId}
          className={cn(
            "m-0 flex-1 animate-in fade-in-0 text-ink text-lg leading-6 duration-(--ca-dur-medium) wrap-break-word",
            desktop && "min-h-13 pt-1",
          )}
        >
          {bottle.why}
        </p>
        <Button asChild className={BUTTON_CLASS}>
          <Link
            href={bottle.href}
            underline="none"
            aria-label={`Drink this, ${bottle.name}`}
          >
            Drink this
          </Link>
        </Button>
        <Button
          variant="outline"
          className={BUTTON_CLASS}
          aria-label={`Not tonight, ${bottle.name}`}
          onClick={onSkip}
        >
          Not tonight
        </Button>
      </div>
    </article>
  );
}

/** Above the card's link; two lines before it is cut, in larger text. */
const BUTTON_CLASS =
  "relative z-10 h-auto min-h-11 w-full whitespace-normal px-2 py-1";

/** `done`: everything put away, or drunk since Home was read. */
function NothingElse({ tonight }: { tonight: ReturnType<typeof useTonight> }) {
  const Glyph = itemTypeTokens.WINE.glyph;
  return (
    <EmptyState
      illustration={<Glyph aria-hidden />}
      className="pt-8 pb-8 [&_[data-slot=empty-disc]]:bg-raised"
      title="Nothing else tonight"
      action={
        <div className="flex flex-col items-center gap-3">
          {tonight.skipped > 0 && (
            <Button
              disabled={tonight.busy}
              onClick={() => void tonight.showAgain()}
            >
              Show them again
            </Button>
          )}
          <Button asChild variant="outline">
            <Link href={ALL_BOTTLES_HREF} underline="none">
              All bottles
            </Link>
          </Button>
        </div>
      }
    />
  );
}

/** The picked cellar's own picks on their way: the cards' places, held. */
function PicksLoading({ desktop }: { desktop: boolean }) {
  return (
    <ShellBlocks
      className={desktop ? "grid grid-cols-3 gap-4" : "flex flex-col gap-2"}
    >
      {[0, 1, 2].map((key) => (
        <Skeleton
          key={key}
          className={cn("w-full rounded-md", desktop ? "h-120" : "h-50")}
        />
      ))}
    </ShellBlocks>
  );
}
