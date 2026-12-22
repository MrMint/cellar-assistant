import { Fragment, type ReactNode } from "react";

/** A word longer than this may be wider than a narrow line. */
const LONG_WORD = 10;

/** The letters in the longest unbroken run: spaces and slashes break a line. */
export const longestWord = (text: string): number =>
  Math.max(0, ...text.split(/[\s/]+/).map((word) => word.length));

/** Cut before a consonant and vowel, three letters from each end. */
const hyphenParts = (word: string): string[] =>
  word.split(/(?<=\p{L}{3})(?=[^aeiouy\P{L}][aeiouy]\p{L}{2})/giu);

/**
 * One long word. The soft hyphens are CSS content, so what is copied is the
 * word as stored. They cut the drawn word into parts, which a screen reader
 * may say one by one, so it reads the whole word beside them, which copying
 * leaves out.
 */
function LongWord({ word }: { word: string }) {
  const parts = hyphenParts(word);
  if (parts.length === 1)
    return <span className="inline-block max-w-full">{word}</span>;
  return (
    <span className="inline-block max-w-full">
      <span className="sr-only select-none">{word}</span>
      <span aria-hidden>
        {parts.map((letters, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed word
          <Fragment key={at}>
            {at > 0 && <span className="before:content-['\00AD']" />}
            {letters}
          </Fragment>
        ))}
      </span>
    </span>
  );
}

/**
 * VA-7: text for a narrow column. It breaks at a space or after a slash
 * first. A long word is a box of its own, so it moves to the next line whole
 * and hyphenates only when it is wider than the line itself.
 */
export function BreakWords({ text }: { text: string }): ReactNode {
  return text.split(/(\s+|\/)/).map((part, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
    <Fragment key={i}>
      {part.length > LONG_WORD && part.trim() !== "" ? (
        <LongWord word={part} />
      ) : (
        part
      )}
      {part === "/" && <wbr />}
    </Fragment>
  ));
}
