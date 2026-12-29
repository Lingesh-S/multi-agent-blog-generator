import { generateHTML, getSchema, type JSONContent } from "@tiptap/react";
import { TableKit } from "@tiptap/extension-table";
import { MarkdownManager } from "@tiptap/markdown";
import { StarterKit } from "@tiptap/starter-kit";

export const formatting = [
  StarterKit.configure({
    // The article title is the only first-level heading
    heading: { levels: [2, 3] },
    // Markdown has no underline
    underline: false,
    link: { openOnClick: false, defaultProtocol: "https" },
  }),
  TableKit,
];

const manager = new MarkdownManager({ extensions: formatting });
const schema = getSchema(formatting);

const INLINE = new Set(["text", "hardBreak"]);
const HOLDS_TEXT = new Set(["paragraph", "heading", "codeBlock"]);

/** Turn a typed or generated address into a safe link target, or null */
export function safeLink(address: string): string | null {
  const text = address.trim();
  if (!text) return null;
  const complete = /^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(complete);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? complete : null;
  } catch {
    return null;
  }
}

/** Run a change on Markdown text without touching fenced or inline code */
function outsideCode(markdown: string, change: (text: string) => string): string {
  const code = /(^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\2[`~]*[ \t]*$|$(?![\s\S]))|(?<!`)(`+)(?!`)[^\n]*?(?<!`)\3(?!`))/gm;
  let result = "";
  let position = 0;
  for (const match of markdown.matchAll(code)) {
    result += change(markdown.slice(position, match.index)) + match[0];
    position = match.index + match[0].length;
  }
  return result + change(markdown.slice(position));
}

/** Fit Markdown into what the editor supports: two heading levels and plain lists */
function simplify(markdown: string): string {
  return outsideCode(markdown.replace(/\r\n/g, "\n"), (text) => text
    .replace(/^(#{1,6})(?=[ \t])/gm, (hashes) => (hashes.length <= 2 ? "##" : "###"))
    .replace(/^(\s*[-*+] )\[[ xX]\] /gm, "$1"));
}

/** The parser can leave loose text between blocks, which the editor would reject */
function repair(node: JSONContent): JSONContent {
  const marks = node.marks?.filter((mark) => mark.type !== "link" || safeLink(mark.attrs?.href ?? ""));
  const fixed = marks ? { ...node, marks } : node;
  if (!node.content || HOLDS_TEXT.has(node.type ?? "")) {
    return node.content ? { ...fixed, content: node.content.map(repair) } : fixed;
  }

  const content: JSONContent[] = [];
  let loose: JSONContent[] = [];
  const endLoose = () => {
    if (loose.length) content.push({ type: "paragraph", content: loose });
    loose = [];
  };
  for (const child of node.content.map(repair)) {
    if (INLINE.has(child.type ?? "")) loose.push(child);
    else {
      endLoose();
      content.push(child);
    }
  }
  endLoose();
  return { ...fixed, content };
}

export function markdownToDocument(markdown: string): JSONContent {
  try {
    const document = repair(manager.parse(simplify(markdown)));
    schema.nodeFromJSON(document).check();
    return document;
  } catch {
    // Keep every word even when the formatting cannot be read
    const paragraphs = markdown.split(/\n\s*\n/).filter((text) => text.trim());
    return {
      type: "doc",
      content: paragraphs.map((text) => ({ type: "paragraph", content: [{ type: "text", text: text.trim() }] })),
    };
  }
}

/** Markdown as HTML for display; it only contains what the editor's own format allows */
export function markdownToHtml(markdown: string): string {
  return generateHTML(markdownToDocument(markdown), formatting);
}

/** Marks where a backslash belongs; the serializer would escape a real one */
const ESCAPE = "\uE000";

/** Stop a plain paragraph such as "1. May" from turning into a list when exported */
function guardParagraphs(node: JSONContent): JSONContent {
  if (!node.content) return node;
  const content = node.content.map(guardParagraphs);
  const first = content[0];
  if (node.type === "paragraph" && first?.type === "text" && first.text) {
    content[0] = {
      ...first,
      text: first.text.replace(/^(\d+)([.)]\s)/, `$1${ESCAPE}$2`).replace(/^(#{1,6}\s|[-+]\s|>)/, `${ESCAPE}$1`),
    };
  }
  return { ...node, content };
}

export function documentToMarkdown(title: string, document: JSONContent): string {
  const body = outsideCode(manager.serialize(guardParagraphs(document)), (text) => text
    .replaceAll(ESCAPE, "\\")
    // The serializer writes HTML entities even where a plain character is safe
    .replace(/&lt;(?![a-z/!?])/gi, "<")
    .replace(/(?<=\S.*)&gt;/g, ">")
    .replace(/\\&gt;/g, "\\>")
    .replace(/&amp;(?!#?\w+;)/g, "&")
    .replace(/\n{3,}/g, "\n\n"));
  return `${title.trim() ? `# ${title.trim()}\n\n` : ""}${body.trim()}\n`;
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

export function wordLabel(count: number): string {
  return `${count} ${count === 1 ? "word" : "words"}`;
}

export function fileName(title: string): string {
  const slug = title.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return `${slug || "untitled"}.md`;
}
