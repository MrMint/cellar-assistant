// Ported from node-red-config tools/review-harness/dc-board.mjs.
//
// One state of a board as a plain HTML page, without the canvas runtime. It runs the board's own
// `class Component extends DCLogic` with the step's props, then fills the <x-dc> markup the way the
// runtime does: <sc-if> branches, <sc-for> repeats, {{dotted.holes}} in text and attributes.
// Handlers and refs become empty attributes, which a static page ignores. The helmet's font link and
// style come along, so layout, fonts and colours match the canvas.
//
// Our boards differ from Fettle's in their props (MC-rules): the state enum is `start`, `show`,
// `state` or the entry's `prop`, and the theme is the `theme` enum, not a `dark` boolean.
import { type BoardProps, frameOf, stateProp } from "./board-rules.ts";
import { boardProps } from "./manifest.ts";

const esc = (s: unknown): string =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

type Scope = Record<string, unknown>;

const get = (o: unknown, p: string): unknown =>
  p
    .split(".")
    .reduce<unknown>(
      (a, k) => (a === null || a === undefined ? undefined : (a as Scope)[k]),
      o,
    );

class DCLogic {
  props: Scope;
  state: Scope;
  constructor(props: Scope) {
    this.props = props || {};
    this.state = {};
  }
  setState(p: Scope | ((s: Scope, props: Scope) => Scope), cb?: () => void) {
    const v = typeof p === "function" ? p(this.state, this.props) : p;
    this.state = { ...this.state, ...v };
    if (cb) cb();
  }
  forceUpdate() {}
}

function subst(s: string, scope: Scope): string {
  return s.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, p: string) => {
    if (/^(true|false)$/.test(p)) return p;
    const v = get(scope, p);
    return v === null ||
      v === undefined ||
      typeof v === "function" ||
      typeof v === "object"
      ? ""
      : esc(v);
  });
}

function fill(mk: string, scope: Scope): string {
  let out = "";
  let i = 0;
  const open = /<(sc-if|sc-for)\b([^>]*)>/g;
  for (;;) {
    open.lastIndex = i;
    const m = open.exec(mk);
    if (!m) {
      out += subst(mk.slice(i), scope);
      break;
    }
    out += subst(mk.slice(i, m.index), scope);
    const tag = m[1] ?? "";
    const attrs = m[2] ?? "";
    const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "g");
    re.lastIndex = m.index + m[0].length;
    let depth = 1;
    let mm: RegExpExecArray | null = re.exec(mk);
    while (mm) {
      depth += mm[1] ? -1 : 1;
      if (!depth) break;
      mm = re.exec(mk);
    }
    if (!mm) throw new Error(`<${tag}> is never closed`);
    const inner = mk.slice(m.index + m[0].length, mm.index);
    i = mm.index + mm[0].length;
    if (tag === "sc-if") {
      const value = /value="\{\{\s*([^}]+?)\s*\}\}"/.exec(attrs);
      if (value && get(scope, value[1] ?? "")) out += fill(inner, scope);
    } else {
      const list = /list="\{\{\s*([^}]+?)\s*\}\}"/.exec(attrs);
      const as = /as="(\w+)"/.exec(attrs);
      if (!list || !as)
        throw new Error(`<sc-for${attrs}> needs list="{{…}}" and as="…"`);
      const items = get(scope, list[1] ?? "");
      (Array.isArray(items) ? items : []).forEach((it, idx) => {
        out += fill(inner, { ...scope, [as[1] ?? "it"]: it, $index: idx });
      });
    }
  }
  return out;
}

type Instance = {
  state: Scope;
  props: Scope;
  renderVals(): Scope;
  componentDidMount?: () => void;
  componentDidUpdate?: (prevProps: Scope, prevState: Scope) => void;
};
type ComponentClass = new (props: Scope) => Instance;

/**
 * How long a board is let run after it mounts. Our boards play their first load on their own
 * timers (a skeleton after `skelAfter`, held `skelHold`, a `load` of 450 to 700 ms) and the state
 * the step names is what shows once that ends. A board that holds a loading state on purpose does
 * so for seconds (`load: 2400` to `4000`), past this horizon, so its loading step stays loading.
 */
export const SETTLE_MS = 1_500;

/** A virtual clock for one render: the board's timers, run in time order, never in real time. */
class Clock {
  now = 0;
  private seq = 0;
  private readonly timers = new Map<
    number,
    { at: number; fn: () => void; every: number | null }
  >();
  set(fn: unknown, ms: unknown, every: boolean): number {
    const id = ++this.seq;
    const delay = Math.max(0, Number(ms) || 0);
    if (typeof fn === "function")
      this.timers.set(id, {
        at: this.now + delay,
        fn: fn as () => void,
        every: every ? Math.max(delay, 1) : null,
      });
    return id;
  }
  clear(id: unknown): void {
    this.timers.delete(Number(id));
  }
  /** The next timer due at or before `until`, taken off the clock (an interval is put back). */
  next(until: number): (() => void) | null {
    let best:
      | [number, { at: number; fn: () => void; every: number | null }]
      | null = null;
    for (const entry of this.timers)
      if (best === null || entry[1].at < best[1].at) best = entry;
    if (best === null || best[1].at > until) return null;
    const [id, t] = best;
    this.now = t.at;
    if (t.every === null) this.timers.delete(id);
    else t.at += t.every;
    return t.fn;
  }
  /** When the earliest timer still waiting is due, or null. */
  pending(): number | null {
    let at: number | null = null;
    for (const t of this.timers.values())
      if (at === null || t.at < at) at = t.at;
    return at;
  }
}

/** The clock the board's timers go to while one render runs (renders are synchronous). */
let active: Clock | null = null;

/** A board, loaded: title, helmet, markup, props, Component and frame size. */
export interface Board {
  readonly file: string;
  readonly title: string;
  readonly helmet: string;
  readonly markup: string;
  readonly props: BoardProps;
  readonly Component: ComponentClass;
  readonly size: { width: number; height: number };
}

/** A board from its text. Throws naming `file` when it has no markup, props or Component. */
export function loadBoard(src: string, file = "board"): Board {
  const a = src.indexOf("<x-dc>");
  const b = src.indexOf("</x-dc>");
  if (a === -1 || b < a) throw new Error(`${file} has no <x-dc> markup`);
  const inner = src.slice(a + "<x-dc>".length, b);
  const helmet = inner.match(/<helmet>([\s\S]*?)<\/helmet>/)?.[1] ?? "";
  const markup = inner.replace(/<helmet>[\s\S]*?<\/helmet>/, "");
  const props = boardProps(src);
  if (props === null)
    throw new Error(`${file} has no data-dc-script with data-props`);
  const js =
    /<script\b(?=[^>]*\bdata-dc-script\b)[^>]*>([\s\S]*?)<\/script>/.exec(
      src,
    )?.[1] ?? "";
  // The board's own script, run with a stub window; its timers go to the render's virtual clock.
  const Component = new Function(
    "DCLogic",
    "window",
    "navigator",
    "setTimeout",
    "clearTimeout",
    "setInterval",
    "clearInterval",
    `${js}\nreturn typeof Component === "undefined" ? null : Component;`,
  )(
    DCLogic,
    {},
    {},
    (fn: unknown, ms: unknown) => active?.set(fn, ms, false) ?? 0,
    (id: unknown) => active?.clear(id),
    (fn: unknown, ms: unknown) => active?.set(fn, ms, true) ?? 0,
    (id: unknown) => active?.clear(id),
  ) as unknown;
  if (typeof Component !== "function")
    throw new Error(`${file}'s script defines no Component`);
  const title = src.match(/<title>([^<]*)<\/title>/)?.[1] ?? file;
  const { width, height } = frameOf(props);
  return {
    file,
    title,
    helmet,
    markup,
    props,
    Component: Component as ComponentClass,
    size: { width, height },
  };
}

/** What one render sets: the step on the state prop, the theme, and the entry's other props. */
export interface RenderAsk {
  readonly step?: string;
  readonly theme?: "dark" | "light";
  readonly prop?: string;
  readonly props?: Readonly<Record<string, unknown>>;
}

/** Every prop at its default (the `$` ones are the canvas's), then the entry's props, the step and the theme. */
export function propsFor(board: Board, ask: RenderAsk = {}): Scope {
  const out: Scope = {};
  for (const [k, v] of Object.entries(board.props)) {
    if (k[0] !== "$" && v && typeof v === "object" && "default" in v)
      out[k] = (v as { default: unknown }).default;
  }
  const prop = stateProp(board.props, ask);
  return {
    ...out,
    ...(ask.props ?? {}),
    ...(ask.step !== undefined && prop !== null ? { [prop]: ask.step } : {}),
    ...(ask.theme !== undefined ? { theme: ask.theme } : {}),
  };
}

/** One state rendered: the page, and a note when the board was still busy at the horizon. */
export interface Rendered {
  readonly html: string;
  readonly note: string | null;
}

/**
 * The step's state as the board shows it once its own first load has played: the Component is
 * mounted, then its timers run on a virtual clock up to `settleMs`, each change followed by
 * componentDidUpdate as the canvas runtime does. A timer due later is left (its state is the
 * step's), and is named in the note.
 */
function settled(
  board: Board,
  props: Scope,
  settleMs: number,
): { scope: Scope; note: string | null } {
  const clock = new Clock();
  active = clock;
  try {
    const c = new board.Component(props);
    const problems: string[] = [];
    const run = (what: string, fn: () => void) => {
      const prevState = c.state;
      try {
        fn();
      } catch (error) {
        problems.push(
          `${what}: ${error instanceof Error ? error.message : String(error)}`,
        );
        return;
      }
      if (c.state !== prevState && typeof c.componentDidUpdate === "function") {
        try {
          c.componentDidUpdate.call(c, c.props, prevState);
        } catch {
          // A board's update hook reaches for refs a static page has not got.
        }
      }
    };
    if (typeof c.componentDidMount === "function")
      run("componentDidMount", () => c.componentDidMount?.call(c));
    for (let n = 0; n < 1_000; n++) {
      const fn = clock.next(settleMs);
      if (fn === null) break;
      run(`a timer at ${clock.now} ms`, fn);
    }
    const later = clock.pending();
    const notes = [
      ...problems.map((p) => `${p} (rendered without it)`),
      ...(later !== null
        ? [`held at ${settleMs} ms: a timer due at ${later} ms did not run`]
        : []),
    ];
    return {
      scope: c.renderVals(),
      note: notes.length > 0 ? notes.join("; ") : null,
    };
  } finally {
    active = null;
  }
}

/** A full HTML page for one state and theme, at the frame's width, after the board settles. */
export function renderFor(
  board: Board,
  ask: RenderAsk = {},
  settleMs = SETTLE_MS,
): Rendered {
  const width =
    typeof ask.props?.width === "number" ? ask.props.width : board.size.width;
  const { scope, note } = settled(board, propsFor(board, ask), settleMs);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(board.title)}</title>
<meta name="viewport" content="width=${width}">
${board.helmet}
<style>html,body{margin:0;padding:0}</style>
</head><body>${fill(board.markup, scope)}</body></html>`;
  return { html, note };
}

/** `renderFor`'s page alone. */
export function pageFor(
  board: Board,
  ask: RenderAsk = {},
  settleMs = SETTLE_MS,
): string {
  return renderFor(board, ask, settleMs).html;
}
