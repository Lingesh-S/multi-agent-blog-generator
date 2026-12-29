import { getSchema } from "@tiptap/react";
import { expect, test } from "vitest";
import { extensions } from "./extensions";
import { countWords, documentToMarkdown, fileName, markdownToDocument, safeLink } from "./markdown";

const schema = getSchema(extensions);

function roundTrip(markdown: string) {
  const document = markdownToDocument(markdown);
  schema.nodeFromJSON(document).check();
  return documentToMarkdown("", document).trim();
}

function paragraph(text: string) {
  return { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

test.each([
  "Plain **bold**, *italic* and `code & <b>`.",
  "## Section\n\n### Detail\n\nText",
  "- one\n- two\n  - nested",
  "1. first\n2. second",
  "> quoted",
  "[site](https://example.com)",
  "```py\n# not a heading\nif a < b & c:\n\n\n    pass\n```",
  "Research & development, 2 < 3 and 5 > 4",
])("keeps %j unchanged", (markdown) => {
  expect(roundTrip(markdown)).toBe(markdown);
});

test("fits every heading into the two editor levels", () => {
  expect(roundTrip("# One\n\n#### Four")).toBe("## One\n\n### Four");
});

test("keeps the text of tables, images and task lists", () => {
  const text = roundTrip("| A | B |\n|---|---|\n| cell one | 2 |\n\n![a chart](https://example.com/c.png)\n\n- [ ] todo item");
  expect(text).toContain("cell one");
  expect(text).toContain("a chart");
  expect(text).toContain("- todo item");
});

test("drops unsafe links but keeps their text", () => {
  expect(roundTrip("[click](javascript:alert(1))")).toBe("click");
});

test.each(["1. May was warm", "# hashtag first", "- not a list", "> not a quote", "a * b * c", "use <b> tags", "&amp; literally"])(
  "exports the plain text %j so that it reads back the same", (text) => {
    const markdown = documentToMarkdown("", paragraph(text));
    expect(markdownToDocument(markdown)).toEqual(paragraph(text));
  },
);

test("puts the title first and handles an empty draft", () => {
  expect(documentToMarkdown("My title", paragraph("Hello"))).toBe("# My title\n\nHello\n");
  expect(documentToMarkdown("", { type: "doc", content: [{ type: "paragraph" }] }).trim()).toBe("");
});

test("names files after the title", () => {
  expect(fileName("Café culture: a guide!")).toBe("cafe-culture-a-guide.md");
  expect(fileName("  ")).toBe("untitled.md");
});

test("accepts only web and mail links", () => {
  expect(safeLink("example.com/page")).toBe("https://example.com/page");
  expect(safeLink("mailto:me@example.com")).toBe("mailto:me@example.com");
  expect(safeLink("javascript:alert(1)")).toBeNull();
  expect(safeLink(" ")).toBeNull();
});

test("counts words", () => {
  expect(countWords(" two  words\n")).toBe(2);
  expect(countWords("")).toBe(0);
});
