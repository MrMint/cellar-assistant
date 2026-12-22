/**
 * `RichTextDisplay` / `RichTextEditor`, the Lexical components behind them
 * (`*Impl`) and the reader that feeds them.
 *
 * Lexical parses `editorState` while the composer renders, so a server render
 * is enough to prove the point that matters: every shape in the review column
 * reaches the component as a state it accepts, where the raw value would have
 * thrown. (Lexical fills the content-editable from an effect, so the text
 * itself is not in its server markup; the structure is. The Lexical-free
 * display draws the text itself, so there it is.)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { stripStyleBlocks } from "@/test-support/markup";
import { RichTextDisplay } from "./RichTextDisplay";
import { RichTextDisplayImpl } from "./RichTextDisplayImpl";
import { RichTextEditor, RichTextEditorFrame } from "./RichTextEditor";
import { RichTextEditorImpl } from "./RichTextEditorImpl";
import {
  lexicalStateFromPlainText,
  plainTextFromRichText,
  richTextFromReviewText,
} from "./rich-text";

const render = (node: ReactNode) =>
  stripStyleBlocks(renderToStaticMarkup(node));

const oldLexical = lexicalStateFromPlainText("Bright cherry.\nLong finish.");

describe("richTextFromReviewText", () => {
  test("old Lexical state, as a string, passes through untouched", () => {
    assert.equal(richTextFromReviewText(oldLexical), oldLexical);
  });

  test("old Lexical state, parsed into an object by the json column", () => {
    assert.deepEqual(
      JSON.parse(richTextFromReviewText(JSON.parse(oldLexical)) ?? "null"),
      JSON.parse(oldLexical),
    );
  });

  test("the rewrite's { body } and plain strings become one paragraph per line", () => {
    const fromBody = JSON.parse(
      richTextFromReviewText({ body: "Nice\nvery nice" }) ?? "null",
    );
    assert.equal(fromBody.root.type, "root");
    assert.deepEqual(
      fromBody.root.children.map(
        (p: { children: { text: string }[] }) => p.children[0]?.text,
      ),
      ["Nice", "very nice"],
    );
    assert.equal(
      richTextFromReviewText("Nice\nvery nice"),
      richTextFromReviewText({ body: "Nice\nvery nice" }),
    );
    assert.equal(
      richTextFromReviewText('{"body":"Nice"}'),
      richTextFromReviewText("Nice"),
      "a stringified { body } is unwrapped too",
    );
  });

  test("text that merely looks like JSON is shown as text", () => {
    const state = JSON.parse(richTextFromReviewText("{not json") ?? "null");
    assert.equal(state.root.children[0].children[0].text, "{not json");
    const other = JSON.parse(richTextFromReviewText('{"a":1}') ?? "null");
    assert.equal(other.root.children[0].children[0].text, '{"a":1}');
  });

  test("nothing to show is null", () => {
    for (const empty of [
      null,
      undefined,
      "",
      "   ",
      { body: "" },
      { body: 3 },
      42,
    ]) {
      assert.equal(richTextFromReviewText(empty), null, JSON.stringify(empty));
    }
  });
});

describe("RichTextDisplay (Lexical-free)", () => {
  test("X21: an article, not an unnamed read-only textbox", () => {
    const html = render(<RichTextDisplay text={oldLexical} />);
    assert.match(html, /^<article\b/);
    assert.doesNotMatch(html, /role="textbox"/);
    assert.doesNotMatch(html, /contentEditable/i);
    assert.doesNotMatch(html, /aria-readonly|aria-autocomplete/);
  });

  test("the words are in the server markup, a paragraph a line", () => {
    const html = render(<RichTextDisplay text={oldLexical} />);
    assert.match(
      html,
      /<p dir="ltr"><span>Bright cherry\.<\/span><\/p><p dir="ltr"><span>Long finish\.<\/span><\/p>/,
    );
  });

  test("all three stored shapes render, with their words, and no Lexical", () => {
    for (const raw of [
      oldLexical,
      JSON.parse(oldLexical),
      { body: "Nice\nvery nice" },
      "Nice\nvery nice",
    ]) {
      const text = richTextFromReviewText(raw);
      assert.ok(text);
      const html = render(<RichTextDisplay text={text} />);
      assert.doesNotMatch(html, /data-lexical/);
      assert.equal(
        html
          .replace(/<[^>]+>/g, " ")
          .replace(/\s+/g, " ")
          .trim(),
        plainTextFromRichText(text),
        JSON.stringify(raw),
      );
    }
  });

  test("a raw { body } is not a state, and throws as Lexical did", () => {
    assert.throws(() => render(<RichTextDisplay text='{"body":"x"}' />));
    assert.throws(() => render(<RichTextDisplayImpl text='{"body":"x"}' />));
  });

  test("the editor's formats, headings, quotes, breaks and empty lines", () => {
    const state = JSON.stringify({
      root: {
        type: "root",
        children: [
          {
            type: "heading",
            tag: "h2",
            children: [{ type: "text", text: "H" }],
          },
          {
            type: "paragraph",
            children: [
              { type: "text", text: "b", format: 1 },
              { type: "text", text: "i", format: 2 },
              { type: "linebreak" },
              { type: "text", text: "u", format: 8 },
              { type: "text", text: "c", format: 16 },
            ],
          },
          { type: "paragraph", children: [] },
          { type: "quote", children: [{ type: "text", text: "q" }] },
        ],
      },
    });
    const html = render(<RichTextDisplay text={state} />);
    assert.match(html, /<h2><span>H<\/span><\/h2>/);
    assert.match(html, /<span><strong>b<\/strong><\/span>/);
    assert.match(html, /<span><em>i<\/em><\/span><br\/>/);
    assert.match(html, /<span class="underline">u<\/span>/);
    assert.match(html, /<code>c<\/code>/);
    assert.match(html, /<p><br\/><\/p>/);
    assert.match(html, /<blockquote><span>q<\/span><\/blockquote>/);
  });

  test("a node it does not know falls back to Lexical, showing the words meanwhile", () => {
    const state = JSON.stringify({
      root: {
        type: "root",
        children: [
          {
            type: "list",
            children: [
              { type: "listitem", children: [{ type: "text", text: "a" }] },
            ],
          },
        ],
      },
    });
    const html = render(<RichTextDisplay text={state} />);
    assert.match(html, /^<article\b[^>]*><p>a<\/p><\/article>$/);
  });

  test("neither the display nor the editor imports Lexical on first load", () => {
    for (const file of ["RichTextDisplay.tsx", "RichTextEditor.tsx"]) {
      const source = readFileSync(
        new URL(`./${file}`, import.meta.url),
        "utf8",
      );
      assert.doesNotMatch(source, /from ["'](@lexical\/|lexical["'])/, file);
    }
  });
});

describe("RichTextDisplayImpl (Lexical, the fallback)", () => {
  test("a read-only content-editable inside the composer, as an article", () => {
    const html = render(<RichTextDisplayImpl text={oldLexical} />);
    assert.match(html, /contentEditable="false"/);
    assert.match(html, /role="article"/);
    assert.doesNotMatch(html, /role="textbox"/);
    assert.doesNotMatch(html, /aria-readonly/);
    assert.doesNotMatch(html, /aria-autocomplete/);
  });
});

describe("plainTextFromRichText", () => {
  test("a state's blocks on one line, empty paragraphs dropped", () => {
    const state = lexicalStateFromPlainText("Bright cherry\n\nlong finish");
    assert.equal(plainTextFromRichText(state), "Bright cherry long finish");
  });

  test("runs inside a block join as written; blocks and list items get a space", () => {
    const state = JSON.stringify({
      root: {
        type: "root",
        children: [
          {
            type: "paragraph",
            children: [
              { type: "text", text: "Very " },
              { type: "text", text: "good", format: 1 },
            ],
          },
          {
            type: "list",
            children: [
              { type: "listitem", children: [{ type: "text", text: "a" }] },
              { type: "listitem", children: [{ type: "text", text: "b" }] },
            ],
          },
        ],
      },
    });
    assert.equal(plainTextFromRichText(state), "Very good a b");
  });

  test("the old editor's state and every adapted shape read as words", () => {
    for (const raw of [{ body: "lovely" }, "lovely", oldLexical]) {
      const text = richTextFromReviewText(raw);
      assert.ok(text);
      assert.notEqual(plainTextFromRichText(text), "");
      assert.doesNotMatch(plainTextFromRichText(text), /[{}]/);
    }
  });

  test("anything unparsable comes back as it was", () => {
    assert.equal(plainTextFromRichText("not json"), "not json");
    assert.equal(plainTextFromRichText('{"nope":1}'), "");
  });
});

describe("RichTextEditor (lazy)", () => {
  test("its frame stands in while Lexical loads: the placeholder when empty", () => {
    const html = render(<RichTextEditorFrame placeholder="Tell us more" />);
    assert.match(html, /^<div data-slot="rich-text-editor" aria-busy="true"/);
    assert.match(html, />Tell us more</);
    assert.doesNotMatch(html, /contentEditable/i);
  });

  test("and the words it opens on, without the placeholder", () => {
    const html = render(<RichTextEditorFrame value={oldLexical} />);
    assert.match(html, />Bright cherry\. Long finish\.</);
    assert.doesNotMatch(html, /Enter some text/);
  });

  test("once loaded, it is the Lexical editor", async () => {
    const editor = <RichTextEditor onChange={() => {}} placeholder="More" />;
    render(editor);
    await import("./RichTextEditorImpl");
    await new Promise((resolve) => setTimeout(resolve, 0));
    const html = render(editor);
    assert.match(html, /role="textbox"/);
    assert.match(html, /contentEditable="true"/);
  });
});

describe("RichTextEditorImpl (Lexical)", () => {
  test("a framed, editable, empty textbox and the placeholder", () => {
    const html = render(
      <RichTextEditorImpl onChange={() => {}} placeholder="Tell us more" />,
    );
    assert.match(html, /^<div\b[^>]*><div[^>]*role="textbox"[^>]*><\/div>/);
    assert.match(html, /contentEditable="true"/);
    assert.match(html, />Tell us more</);
  });

  test("the frame outlines the field in edge-2, as Input does (H-17)", () => {
    for (const html of [
      render(<RichTextEditorImpl onChange={() => {}} />),
      render(<RichTextEditorFrame placeholder="More" />),
    ]) {
      const frame =
        /data-slot="rich-text-editor"[^>]*class="([^"]*)"|class="([^"]*)"[^>]*data-slot="rich-text-editor"/.exec(
          html,
        );
      const classes = frame?.[1] ?? frame?.[2] ?? "";
      assert.match(classes, /\bborder-edge-2\b/);
      assert.doesNotMatch(classes, /\bborder-input\b/);
    }
  });

  test("the box takes a name from its label (ITEM-25)", () => {
    const html = render(
      <RichTextEditorImpl onChange={() => {}} label="Your note" />,
    );
    assert.match(html, /role="textbox"[^>]*aria-label="Your note"/);
  });

  test("readonly turns editing off", () => {
    const html = render(
      <RichTextEditorImpl onChange={() => {}} readonly value={oldLexical} />,
    );
    assert.match(html, /contentEditable="false"/);
  });
});
