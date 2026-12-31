import { Extension, type Editor, type JSONContent } from "@tiptap/react";
import { closeHistory } from "@tiptap/pm/history";
import type { Node, Slice } from "@tiptap/pm/model";
import { type EditorState, Plugin, PluginKey, Selection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { documentToMarkdown, markdownToDocument } from "./markdown";

const CONTEXT = 600;

/** The part of the article an edit replaces */
export interface Target {
  from: number;
  to: number;
  /** Words inside one paragraph, or one or more whole blocks */
  kind: "inline" | "blocks";
  markdown: string;
}

/** Widen a range to the whole words or sentences it touches */
function widen(text: string, from: number, to: number, unit: "word" | "sentence"): [number, number] {
  const parts = [...new Intl.Segmenter(undefined, { granularity: unit }).segment(text)]
    .filter(({ index, segment }) => segment.trim() && index < to && index + segment.trimEnd().length > from);
  const last = parts.at(-1);
  return last ? [Math.min(from, parts[0]!.index), Math.max(to, last.index + last.segment.trimEnd().length)] : [from, to];
}

/**
 * Work out what the selection covers.
 *
 * Part of a paragraph, a heading or a list item is edited in place. A whole
 * paragraph, or anything that spans several, is replaced as complete blocks.
 * Half a sentence cannot be rewritten well, so a selection that runs over the
 * end of a sentence, or that text is added to, grows to whole sentences.
 */
export function pickTarget(state: EditorState, wholeSentences = false): Target | null {
  const { doc, selection } = state;
  if (selection.empty || !("$from" in selection)) return null;
  let { from, to } = selection;
  let end = doc.resolve(to);

  // Triple click selects up to the start of the next paragraph
  if (end.parent.isTextblock && end.parentOffset === 0 && end.depth > 0) {
    const previous = Selection.findFrom(doc.resolve(end.before()), -1, true);
    if (!previous || previous.to <= from) return null;
    to = previous.to;
    end = doc.resolve(to);
  }
  let start = doc.resolve(from);

  let hasCode = false;
  doc.nodesBetween(from, to, (node) => { hasCode ||= node.type.name === "codeBlock"; });
  if (hasCode) return null;

  if (start.sameParent(end) && start.parent.isTextblock) {
    const text = start.parent.textBetween(start.parentOffset, end.parentOffset, undefined, " ");
    if (!text.trim()) return null;
    const base = start.start();
    const all = start.parent.textBetween(0, start.parent.content.size, undefined, " ");
    let range = widen(all, from - base + text.length - text.trimStart().length, to - base - (text.length - text.trimEnd().length), "word");
    const sentences = widen(all, ...range, "sentence");
    const parts = [...new Intl.Segmenter(undefined, { granularity: "sentence" }).segment(all.slice(...range).trim())];
    if (wholeSentences || parts.length > 1) range = sentences;
    from = base + range[0];
    to = base + range[1];
    start = doc.resolve(from);
    end = doc.resolve(to);
    const isWhole = start.parentOffset === 0 && to === start.end();
    if (!(isWhole && start.depth === 1 && start.parent.type.name === "paragraph")) {
      const part = start.parent.cut(start.parentOffset, end.parentOffset).content.toJSON() as JSONContent[];
      return { from, to, kind: "inline", markdown: toMarkdown([{ type: "paragraph", content: part }]) };
    }
  }

  const blocksFrom = start.depth ? start.before(1) : from;
  const blocksTo = end.depth ? end.after(1) : to;
  const markdown = toMarkdown(doc.slice(blocksFrom, blocksTo).content.toJSON() as JSONContent[]);
  return markdown ? { from: blocksFrom, to: blocksTo, kind: "blocks", markdown } : null;
}

function toMarkdown(content: JSONContent[]) {
  return documentToMarkdown("", { type: "doc", content }).trim();
}

/** The text around the target, so the model can match it */
export function surroundings(doc: Node, { from, to }: Pick<Target, "from" | "to">) {
  const text = (start: number, end: number) => doc.textBetween(start, end, "\n", " ").trim();
  return { before: text(Math.max(0, from - CONTEXT), from), after: text(to, Math.min(doc.content.size, to + CONTEXT)) };
}

/** Turn the model's Markdown into what can take the target's place */
export function replacement(kind: Target["kind"], markdown: string): JSONContent[] {
  const blocks = markdownToDocument(markdown).content ?? [];
  if (kind === "blocks") return blocks;

  const lines: JSONContent[][] = [];
  const collect = (node: JSONContent) => {
    if (node.type === "paragraph" || node.type === "heading" || node.type === "codeBlock") lines.push(node.content ?? []);
    else node.content?.forEach(collect);
  };
  blocks.forEach(collect);
  return lines.filter((line) => line.length)
    .flatMap((line, index) => (index ? [{ type: "text", text: " " }, ...line] : line));
}

interface Review { from: number; to: number; original: Slice; box: HTMLElement }

const reviewKey = new PluginKey<Review | null>("review");

/**
 * Marks the text under review and shows a box below it.
 *
 * Both are decorations: the article itself, and so the saved draft, only
 * changes when the author accepts.
 */
export const ReviewExtension = Extension.create({
  name: "review",
  addProseMirrorPlugins() {
    return [new Plugin<Review | null>({
      key: reviewKey,
      state: {
        init: () => null,
        apply(tr, review) {
          const next = tr.getMeta(reviewKey) as Review | null | undefined;
          if (next !== undefined) return next;
          if (!review || !tr.docChanged) return review;
          const from = tr.mapping.map(review.from, 1);
          const to = tr.mapping.map(review.to, -1);
          // Once the author changes the text itself, the suggestion no longer fits
          return from < to && tr.doc.slice(from, to).eq(review.original) ? { ...review, from, to } : null;
        },
      },
      props: {
        decorations(state) {
          const review = reviewKey.getState(state);
          if (!review) return null;
          const end = state.doc.resolve(review.to);
          return DecorationSet.create(state.doc, [
            Decoration.inline(review.from, review.to, { class: "review-old" }),
            Decoration.widget(end.parent.isTextblock ? end.after() : review.to, review.box, {
              side: -1, key: "review", stopEvent: () => true, ignoreSelection: true,
            }),
          ]);
        },
      },
    })];
  },
});

export function startReview(editor: Editor, { from, to }: Target): HTMLElement {
  const box = document.createElement("div");
  box.className = "review";
  box.contentEditable = "false";
  const { state, view } = editor;
  // Without a selection the menu closes and the marked text is easy to see
  view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(to), -1))
    .setMeta(reviewKey, { from, to, original: state.doc.slice(from, to), box }));
  return box;
}

export function isReviewing(state: EditorState): boolean {
  return !!reviewKey.getState(state);
}

export function endReview(editor: Editor) {
  if (!editor.isDestroyed && isReviewing(editor.state)) {
    editor.view.dispatch(editor.state.tr.setMeta(reviewKey, null));
  }
}

/** Put the new text in place, as one step that undo takes back */
export function acceptReview(editor: Editor, kind: Target["kind"], markdown: string) {
  const { state, view } = editor;
  const review = reviewKey.getState(state);
  if (!review) return;
  const nodes = replacement(kind, markdown).map((node) => state.schema.nodeFromJSON(node));
  const tr = closeHistory(state.tr).replaceWith(review.from, review.to, nodes).setMeta(reviewKey, null);
  tr.setSelection(Selection.near(tr.doc.resolve(tr.mapping.map(review.to)), -1));
  view.dispatch(tr);
  view.focus();
}
