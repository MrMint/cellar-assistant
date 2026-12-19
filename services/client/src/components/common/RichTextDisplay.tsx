"use client";

import { createElement, lazy, type ReactNode, Suspense } from "react";
import { cn } from "@/lib/utils";
import { plainTextFromRichText, RICH_TEXT_CONTENT } from "./rich-text";

export type RichTextDisplayProps = {
  text: string;
};

type StateNode = {
  type?: unknown;
  text?: unknown;
  tag?: unknown;
  format?: unknown;
  direction?: unknown;
  children?: unknown;
};

/**
 * The node types a review can hold: what `RichTextPlugin` registers and the
 * editor (no toolbar, no lists or links) can produce, by typing, a shortcut
 * or a paste. Every shape `richTextFromReviewText` gives is made of these.
 */
const KNOWN_TYPES = new Set([
  "root",
  "paragraph",
  "heading",
  "quote",
  "text",
  "tab",
  "linebreak",
]);
const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);

/** Lexical's text-format bits. */
const BOLD = 1;
const ITALIC = 2;
const STRIKETHROUGH = 4;
const UNDERLINE = 8;
const CODE = 16;
const SUBSCRIPT = 32;
const SUPERSCRIPT = 64;
const HIGHLIGHT = 128;

const childrenOf = (node: StateNode): StateNode[] =>
  Array.isArray(node.children) ? (node.children as StateNode[]) : [];

const isKnown = (node: StateNode): boolean =>
  typeof node === "object" &&
  node !== null &&
  typeof node.type === "string" &&
  KNOWN_TYPES.has(node.type) &&
  (node.type !== "heading" ||
    (typeof node.tag === "string" && HEADING_TAGS.has(node.tag))) &&
  childrenOf(node).every(isKnown);

/**
 * A serialized state's root, or a throw — as Lexical's own parser threw on
 * a value that is not a state (`richTextFromReviewText` adapts every stored
 * shape first).
 */
const rootOf = (text: string): StateNode => {
  const root = (JSON.parse(text) as { root?: StateNode } | null)?.root;
  if (typeof root !== "object" || root === null || root.type !== "root") {
    throw new Error("RichTextDisplay: not a serialized editor state");
  }
  return root;
};

const renderText = (node: StateNode, key: number): ReactNode => {
  const format = typeof node.format === "number" ? node.format : 0;
  let out: ReactNode = typeof node.text === "string" ? node.text : "";
  const decoration = cn(
    format & UNDERLINE && "underline",
    format & STRIKETHROUGH && "line-through",
  );
  if (decoration !== "") out = <span className={decoration}>{out}</span>;
  if (format & ITALIC) out = <em>{out}</em>;
  if (format & BOLD) out = <strong>{out}</strong>;
  if (format & CODE) out = <code>{out}</code>;
  if (format & SUBSCRIPT) out = <sub>{out}</sub>;
  if (format & SUPERSCRIPT) out = <sup>{out}</sup>;
  if (format & HIGHLIGHT) out = <mark>{out}</mark>;
  return <span key={key}>{out}</span>;
};

const renderNode = (node: StateNode, key: number): ReactNode => {
  if (node.type === "linebreak") return <br key={key} />;
  if (node.type === "text" || node.type === "tab") return renderText(node, key);
  const children = childrenOf(node).map(renderNode);
  const dir =
    node.direction === "ltr" || node.direction === "rtl"
      ? node.direction
      : undefined;
  // An empty block keeps its line, as the editor draws it.
  const inner = children.length === 0 ? <br /> : children;
  if (node.type === "heading") {
    return createElement(String(node.tag), { key, dir }, inner);
  }
  if (node.type === "quote") {
    return (
      <blockquote key={key} dir={dir}>
        {inner}
      </blockquote>
    );
  }
  return (
    <p key={key} dir={dir}>
      {inner}
    </p>
  );
};

const LexicalDisplay = lazy(() =>
  import("./RichTextDisplayImpl").then((mod) => ({
    default: mod.RichTextDisplayImpl,
  })),
);

/**
 * Read-only review text. A state made of the nodes the editor writes is
 * drawn here, as plain elements, with no Lexical on the page at all. A state
 * holding anything else loads the Lexical display (`RichTextDisplayImpl`),
 * showing its words until it arrives.
 *
 * Either way it is an `article`, never a textbox (X21): a review is a
 * self-contained piece of writing, not an unnamed read-only input.
 */
export const RichTextDisplay = ({ text }: RichTextDisplayProps) => {
  const root = rootOf(text);
  if (!isKnown(root)) {
    return (
      <Suspense
        fallback={
          <article className={RICH_TEXT_CONTENT}>
            <p>{plainTextFromRichText(text)}</p>
          </article>
        }
      >
        <LexicalDisplay text={text} />
      </Suspense>
    );
  }
  return (
    <article className={RICH_TEXT_CONTENT}>
      {childrenOf(root).map(renderNode)}
    </article>
  );
};
