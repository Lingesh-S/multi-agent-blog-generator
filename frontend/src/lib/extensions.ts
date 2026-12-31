import { Placeholder } from "@tiptap/extension-placeholder";
import { Selection } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import { formatting } from "./markdown";
import { ReviewExtension } from "./selection";

export const extensions = [
  ...formatting,
  ReviewExtension,
  // Keeps the selected text visible while the author types in the AI menu
  Selection.configure({ className: "selected-text" }),
  Markdown,
  Placeholder.configure({ placeholder: "Start writing" }),
];
