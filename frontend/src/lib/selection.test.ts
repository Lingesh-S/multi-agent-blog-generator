import { Editor } from "@tiptap/react";
import { afterEach, expect, test } from "vitest";
import { extensions } from "./extensions";
import { documentToMarkdown, markdownToDocument } from "./markdown";
import { acceptReview, endReview, isReviewing, pickTarget, startReview, surroundings } from "./selection";

let editor: Editor;
afterEach(() => editor.destroy());

function open(markdown: string) {
  editor = new Editor({ element: document.createElement("div"), extensions, content: markdownToDocument(markdown) });
}

/** Select from the start of one text to the end of another */
function select(first: string, last = first) {
  let from = -1;
  let to = -1;
  editor.state.doc.descendants((node, position) => {
    if (!node.isText) return;
    const start = node.text!.indexOf(first);
    if (from < 0 && start >= 0) from = position + start;
    const end = node.text!.indexOf(last);
    if (end >= 0) to = position + end + last.length;
  });
  editor.commands.setTextSelection({ from, to });
  return pickTarget(editor.state);
}

function replaceWith(markdown: string) {
  const target = pickTarget(editor.state)!;
  startReview(editor, target);
  acceptReview(editor, target.kind, markdown);
  editor.state.doc.check();
  return text();
}

const text = () => documentToMarkdown("", editor.getJSON()).trim();

test("replaces words inside a paragraph and leaves the rest alone", () => {
  open("One **two** three four.\n\nLast.");
  expect(select(" three ")).toMatchObject({ kind: "inline", markdown: "three" });
  expect(replaceWith("3")).toBe("One **two** 3 four.\n\nLast.");
});

test("keeps formatting in the selected Markdown", () => {
  open("See [the guide](https://example.com) for **more** help.");
  expect(select("See", "more")?.markdown).toBe("See [the guide](https://example.com) for **more**");
});

test("grows a selection to whole words, and to sentences when it needs them", () => {
  open("First one here. Second one there. Third.");
  expect(select("cond on")?.markdown).toBe("Second one");
  expect(select("here. Second")?.markdown).toBe("First one here. Second one there.");
  select("Second");
  expect(pickTarget(editor.state, true)?.markdown).toBe("Second one there.");
});

test("lets a whole paragraph become several", () => {
  open("First.\n\nSecond.\n\nThird.");
  expect(select("Second.")?.kind).toBe("blocks");
  expect(replaceWith("New one.\n\n- a\n- b")).toBe("First.\n\nNew one.\n\n- a\n- b\n\nThird.");
});

test("widens a selection over several blocks to all of them", () => {
  open("## Title\n\nFirst part.\n\n- one\n- two\n\nEnd.");
  expect(select("part", "one")?.markdown).toBe("First part.\n\n- one\n- two");
  expect(replaceWith("Short.")).toBe("## Title\n\nShort.\n\nEnd.");
});

test("keeps headings and list items what they are", () => {
  open("## Old title\n\n- first\n- second");
  select("Old title");
  expect(replaceWith("## New title\n\nextra")).toBe("## New title extra\n\n- first\n- second");
  select("second");
  expect(replaceWith("- changed")).toBe("## New title extra\n\n- first\n- changed");
});

test("ignores the next paragraph after a triple click", () => {
  open("First.\n\nSecond.");
  editor.commands.setTextSelection({ from: 1, to: 9 });
  expect(pickTarget(editor.state)?.markdown).toBe("First.");
});

test("offers nothing for spaces, code or an empty selection", () => {
  open("a   b\n\n```\ncode\n```");
  editor.commands.setTextSelection({ from: 2, to: 4 });
  expect(pickTarget(editor.state)).toBeNull();
  expect(select("a", "code")).toBeNull();
  editor.commands.setTextSelection(1);
  expect(pickTarget(editor.state)).toBeNull();
});

test("a review does not change the article until it is accepted", () => {
  open("One two three.");
  const before = editor.getJSON();
  startReview(editor, select("two")!);
  expect(editor.view.dom.querySelector(".review-old")?.textContent).toBe("two");
  expect(editor.getJSON()).toEqual(before);
  endReview(editor);
  expect(editor.view.dom.querySelector(".review")).toBeNull();
  expect(editor.getJSON()).toEqual(before);
});

test("a review follows edits elsewhere and ends when its own text changes", () => {
  open("One two three.");
  const target = select("two")!;
  startReview(editor, target);
  editor.commands.insertContentAt(1, "Zero ");
  expect(isReviewing(editor.state)).toBe(true);
  expect(editor.view.dom.querySelector(".review-old")?.textContent).toBe("two");
  editor.commands.insertContentAt(target.from + 6, "x");
  expect(isReviewing(editor.state)).toBe(false);
});

test("undo takes an accepted edit back in one step", () => {
  open("One two three.");
  select("two");
  expect(replaceWith("2")).toBe("One 2 three.");
  editor.commands.undo();
  expect(text()).toBe("One two three.");
});

test("gives the model the text around the selection", () => {
  open("Before.\n\nPick me now.\n\nAfter.");
  expect(surroundings(editor.state.doc, select("me")!)).toEqual({ before: "Before.\nPick", after: "now.\nAfter." });
});
