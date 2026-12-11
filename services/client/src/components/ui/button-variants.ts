/**
 * `buttonVariants`, kept out of `button.tsx` so server components can import
 * it: this module has no "use client" (client-boundary.test.ts).
 *
 * Changed from the shadcn new-york registry output (review these on any
 * re-vendor), to KIT § 2 "Buttons":
 * - 44 tall, r8, t-head; text buttons at least 44 wide; `sm` and `icon-sm`
 *   stay for dense desktop rows only;
 * - `default` is the primary, the act fill (one per screen); `outline` and
 *   `secondary` are both the kit's secondary, a 1 px edge-2 outline in ink
 *   (3:1, A11Y-1; ink-3 on raised, by globals.css);
 *   `quiet` is act-ink text (doing), `quiet-muted` ink-2 text ("Finish
 *   later", "Not this", unlink); `ghost` is ink text with a surface hover.
 *   Worded (non-icon) `ghost`, `quiet` and `quiet-muted` buttons all carry
 *   the secondary's 1 px edge-2 outline (3:1 in both themes): where a board
 *   draws a bare teal text action (`.tbtn`: "Clear", "Jump to a letter",
 *   "Undo"), the app draws it outlined (FR-1, FR-21, owner rule: every
 *   control keeps a 3:1 fill or outline). `quiet-outline` is the same as
 *   `quiet` now, kept for its callers. Icon sizes stay bare glyphs;
 * - press .97 over `--ca-dur-micro`, transform and colour only; disabled is
 *   the same control at 40 %;
 * - `destructive` is danger text + outline, with its trash glyph beside the
 *   word (KIT: only inside a confirm). No solid danger anywhere.
 * - the sizes under 44 (`sm`, `xs`, `icon-sm`, `icon-xs`) draw as before but
 *   carry a transparent `after:` hit area of at least 44 x 44 (touch audit
 *   3), so a phone tap lands; a caller's own `after:inset` wins in `cn()`.
 * The press sound lives in `button.tsx` (`feedback("primary" | "press")`).
 */
import { cva } from "class-variance-authority";

export const buttonVariants = cva(
  "t-head inline-flex min-w-11 shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-md outline-none transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2 active:scale-97 disabled:pointer-events-none disabled:opacity-40 aria-disabled:opacity-40 aria-invalid:border-destructive motion-reduce:active:scale-100 [&_svg:not([class*='size-'])]:size-5 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground active:opacity-85 [@media(hover:hover)]:hover:opacity-90",
        destructive:
          "border border-destructive bg-transparent text-destructive active:bg-raised [@media(hover:hover)]:hover:bg-raised",
        outline:
          "border border-edge-2 bg-transparent text-ink active:bg-raised [@media(hover:hover)]:hover:bg-raised",
        secondary:
          "border border-edge-2 bg-transparent text-ink active:bg-raised [@media(hover:hover)]:hover:bg-raised",
        ghost:
          "text-ink active:bg-raised [@media(hover:hover)]:hover:bg-raised",
        quiet:
          "text-act-ink active:scale-100 active:opacity-60 [@media(hover:hover)]:hover:bg-raised",
        "quiet-muted":
          "text-ink-2 active:scale-100 active:opacity-60 [@media(hover:hover)]:hover:bg-raised",
        "quiet-outline":
          "border border-edge-2 bg-transparent text-act-ink active:bg-raised [@media(hover:hover)]:hover:bg-raised",
        link: "text-act-ink underline-offset-4 hover:underline",
      },
      size: {
        default: "h-11 px-4 py-0 has-[>svg]:px-3",
        xs: "t-micro relative h-6 after:absolute after:-inset-3 min-w-0 gap-1 rounded-sm px-2 has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "t-cap relative h-9 after:absolute after:-inset-1.5 gap-1.5 px-3 font-semibold has-[>svg]:px-2.5 [&_svg:not([class*='size-'])]:size-4",
        lg: "h-12 px-6 has-[>svg]:px-5",
        icon: "size-11",
        "icon-xs":
          "relative size-6 min-w-0 rounded-sm after:absolute after:-inset-3 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "relative size-9 min-w-0 after:absolute after:-inset-1.5 [&_svg:not([class*='size-'])]:size-4",
        "icon-lg": "size-12",
      },
    },
    compoundVariants: [
      {
        variant: ["quiet", "quiet-muted", "quiet-outline"],
        size: "default",
        class: "px-2.5 has-[>svg]:px-2.5",
      },
      // FR-1 / FR-21 (F-163..F-166): a worded button is never bare text. The
      // text variants draw the secondary's 1 px edge-2 outline (3:1 in both
      // themes, ink-3 on raised and glass); glyph-only sizes stay bare.
      {
        variant: ["ghost", "quiet", "quiet-muted"],
        size: ["default", "sm", "xs", "lg"],
        class: "border border-edge-2 bg-transparent",
      },
    ],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);
