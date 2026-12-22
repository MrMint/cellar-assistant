"use client";

import { lazy, Suspense } from "react";
import { cn } from "@/lib/utils";
import { plainTextFromRichText, RICH_TEXT_CONTENT } from "./rich-text";

export type RichTextEditorProps = {
  initialText?: string;
  value?: string;
  placeholder?: string;
  readonly?: boolean;
  /** The box's accessible name; a placeholder is not one. */
  label?: string;
  onChange: (editorState: string) => void;
};

/**
 * The editor's frame while Lexical loads: the same box, with the text it
 * opens on (as words) or its placeholder, so nothing moves when it arrives.
 */
export const RichTextEditorFrame = ({
  initialText,
  value,
  placeholder = "Enter some text...",
}: Omit<RichTextEditorProps, "onChange">) => {
  const text = value ?? initialText;
  const words =
    text === undefined || text === "" ? "" : plainTextFromRichText(text);
  return (
    <div
      data-slot="rich-text-editor"
      aria-busy="true"
      className="relative rounded-md border border-edge-2 bg-card transition-[border-color] focus-within:border-act-ink"
    >
      <div className={cn(RICH_TEXT_CONTENT, "rounded-sm")}>
        <p>{words === "" ? " " : words}</p>
      </div>
      {words === "" && (
        <div className="t-body pointer-events-none absolute top-4 left-4 select-none text-ink-3">
          {placeholder}
        </div>
      )}
    </div>
  );
};

const LazyEditor = lazy(() =>
  import("./RichTextEditorImpl").then((mod) => ({
    default: mod.RichTextEditorImpl,
  })),
);

/**
 * Review and note text, edited through Lexical. Lexical (~80 KB gzip) is not
 * on any route's first load: its chunk is fetched when an editor first
 * renders, and the frame stands in until it arrives (perf-1202 P6).
 */
export const RichTextEditor = (props: RichTextEditorProps) => (
  <Suspense fallback={<RichTextEditorFrame {...props} />}>
    <LazyEditor {...props} />
  </Suspense>
);
