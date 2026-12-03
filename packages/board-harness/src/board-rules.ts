// Rules for reading a design board's props, shared by board-shot (S1) and the gates (S2) so the two
// never disagree. Owned by the build lead (boards-cast plan, MC-rules); a change is a ruling.
//
// Our boards (.dc.html, the 2026-11 redesign) keep their tweaks in
// `<script type="text/x-dc" data-dc-script data-props='…'>`: a state enum usually named `start`
// (sometimes `show` or `state`), a `theme` enum (`dark` / `light`), and `$preview` (the frame).

export interface EnumProp {
  readonly editor: "enum";
  readonly options: readonly string[];
  readonly default?: string;
}

export type BoardProps = Readonly<Record<string, unknown>>;

/** The parts of a manifest entry these rules read. */
export interface EntryProps {
  readonly prop?: string;
  readonly props?: Readonly<Record<string, unknown>>;
}

export const STATE_PROPS = ["start", "show", "state"] as const;

export function isEnum(v: unknown): v is EnumProp {
  if (typeof v !== "object" || v === null) return false;
  const e = v as { editor?: unknown; options?: unknown };
  return (
    e.editor === "enum" &&
    Array.isArray(e.options) &&
    e.options.every((o) => typeof o === "string")
  );
}

/**
 * The prop whose options are the board's steps: the entry's `prop` when set (it must be an enum),
 * else the first of `start`, `show`, `state` that is an enum, else null (the entry must then name
 * a `prop`).
 */
export function stateProp(
  props: BoardProps,
  entry: EntryProps = {},
): string | null {
  if (entry.prop !== undefined) {
    return isEnum(props[entry.prop]) ? entry.prop : null;
  }
  for (const name of STATE_PROPS) if (isEnum(props[name])) return name;
  return null;
}

/** The themes a board draws, from its `theme` enum; a board with none draws only `dark`. */
export function themesOf(props: BoardProps): readonly ("dark" | "light")[] {
  const t = props.theme;
  if (!isEnum(t)) return ["dark"];
  return t.options.filter(
    (o): o is "dark" | "light" => o === "dark" || o === "light",
  );
}

export interface Frame {
  readonly width: number;
  readonly height: number;
  readonly viewport: "phone" | "desktop";
}

/** Width at or above which a frame is a desktop frame (the app's `md` breakpoint). */
export const DESKTOP_MIN_WIDTH = 900;

/** The frame size: `$preview`, with `entry.props.width` (a number) overriding the width. */
export function frameOf(props: BoardProps, entry: EntryProps = {}): Frame {
  const p = props.$preview as { width?: unknown; height?: unknown } | undefined;
  const baseW = typeof p?.width === "number" ? p.width : 390;
  const height = typeof p?.height === "number" ? p.height : 844;
  const w = entry.props?.width;
  const width = typeof w === "number" ? w : baseW;
  return {
    width,
    height,
    viewport: width >= DESKTOP_MIN_WIDTH ? "desktop" : "phone",
  };
}

/** Fettle's `normalise` (node-red-config tools/pre-pr-check.ts), copied: quotes, entities, space. */
export function normalise(text: string): string {
  return text
    .replace(/\{\s*(["'`])\s*\1\s*\}/g, " ")
    .replace(/&apos;|&rsquo;|&#39;|&#x27;|[‘’]/g, "'")
    .replace(/&quot;|&ldquo;|&rdquo;|[“”]/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}
