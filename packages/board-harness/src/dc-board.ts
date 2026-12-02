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

type ComponentClass = new (props: Scope) => { renderVals(): Scope };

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
  // The board's own script, run with stub window and timers: it only computes renderVals.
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
    () => 0,
    () => {},
    () => 0,
    () => {},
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

/** A full HTML page for one state and theme, at the frame's width. */
export function pageFor(board: Board, ask: RenderAsk = {}): string {
  const width =
    typeof ask.props?.width === "number" ? ask.props.width : board.size.width;
  const scope = new board.Component(propsFor(board, ask)).renderVals();
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(board.title)}</title>
<meta name="viewport" content="width=${width}">
${board.helmet}
<style>html,body{margin:0;padding:0}</style>
</head><body>${fill(board.markup, scope)}</body></html>`;
}
