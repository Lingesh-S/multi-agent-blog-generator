import { type Editor, useEditorState } from "@tiptap/react";
import { type FormEvent, useState } from "react";
import { safeLink } from "./lib/markdown";

const STYLES = { paragraph: "Text", h2: "Heading", h3: "Subheading" };

function Tool({ label, active, disabled, onPress, children }: {
  label: string; active?: boolean; disabled?: boolean; onPress: () => void; children: React.ReactNode;
}) {
  return (
    <button
      type="button" className="tool" title={label} aria-label={label} aria-pressed={active} disabled={disabled}
      // Keep the selection in the article
      onMouseDown={(event) => event.preventDefault()} onClick={onPress}
    >
      {children}
    </button>
  );
}

function Icon({ path }: { path: string }) {
  return <svg viewBox="0 0 20 20" aria-hidden="true"><path d={path} /></svg>;
}

export function Toolbar({ editor }: { editor: Editor }) {
  const [link, setLink] = useState<string | null>(null);
  const [linkError, setLinkError] = useState("");
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      style: current.isActive("heading", { level: 2 }) ? "h2" : current.isActive("heading", { level: 3 }) ? "h3" : "paragraph",
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      bullet: current.isActive("bulletList"),
      ordered: current.isActive("orderedList"),
      quote: current.isActive("blockquote"),
      link: current.isActive("link"),
      canUndo: current.can().undo(),
      canRedo: current.can().redo(),
      canLink: current.isActive("link") || !current.state.selection.empty,
    }),
  });
  const run = () => editor.chain().focus();

  const setStyle = (style: string) => {
    if (style === "paragraph") run().setParagraph().run();
    else run().setHeading({ level: style === "h2" ? 2 : 3 }).run();
  };

  const openLink = () => {
    setLinkError("");
    setLink(link === null ? editor.getAttributes("link").href ?? "" : null);
  };

  const applyLink = (event: FormEvent) => {
    event.preventDefault();
    const href = safeLink(link ?? "");
    if (link?.trim() && !href) {
      setLinkError("Enter a web address, like example.com");
      return;
    }
    const chain = run().extendMarkRange("link");
    if (href) chain.setLink({ href }).run();
    else chain.unsetLink().run();
    setLink(null);
  };

  return (
    <div className="toolbar">
      <div className="tools" role="toolbar" aria-label="Formatting">
        <Tool label="Undo" disabled={!state.canUndo} onPress={() => run().undo().run()}><Icon path="M7 4 3.5 7.5 7 11M3.5 7.5h8a4.5 4.5 0 0 1 0 9H8" /></Tool>
        <Tool label="Redo" disabled={!state.canRedo} onPress={() => run().redo().run()}><Icon path="m13 4 3.5 3.5L13 11m3.5-3.5h-8a4.5 4.5 0 0 0 0 9H12" /></Tool>
        <select aria-label="Text style" value={state.style} onChange={(event) => setStyle(event.target.value)}>
          {Object.entries(STYLES).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
        <Tool label="Bold" active={state.bold} onPress={() => run().toggleBold().run()}><b>B</b></Tool>
        <Tool label="Italic" active={state.italic} onPress={() => run().toggleItalic().run()}><i>I</i></Tool>
        <Tool label="Link" active={state.link} disabled={!state.canLink} onPress={openLink}><Icon path="M8.5 11.5a3 3 0 0 0 4.2 0l2.9-2.9a3 3 0 0 0-4.2-4.2l-1 1M11.5 8.5a3 3 0 0 0-4.2 0l-2.9 2.9a3 3 0 0 0 4.2 4.2l1-1" /></Tool>
        <Tool label="Bulleted list" active={state.bullet} onPress={() => run().toggleBulletList().run()}><Icon path="M8 5h9M8 10h9M8 15h9M3.5 5h.01M3.5 10h.01M3.5 15h.01" /></Tool>
        <Tool label="Numbered list" active={state.ordered} onPress={() => run().toggleOrderedList().run()}><Icon path="M8.5 5H17M8.5 10H17M8.5 15H17M3 4l1.3-.8V7.5M2.8 12.7c.2-1.5 2.7-1.3 2.4.1-.1.7-1.5 1.5-2.3 2.7h2.5" /></Tool>
        <Tool label="Quote" active={state.quote} onPress={() => run().toggleBlockquote().run()}><Icon path="M8 6c-3 .5-4 2.5-4 5.5V14h4v-4H5.5M16 6c-3 .5-4 2.5-4 5.5V14h4v-4h-2.5" /></Tool>
      </div>
      {link !== null && (
        <form className="link-form" onSubmit={applyLink} onKeyDown={(event) => { if (event.key === "Escape") setLink(null); }}>
          <input
            autoFocus aria-label="Link address" placeholder="example.com" value={link}
            aria-invalid={!!linkError} onChange={(event) => { setLink(event.target.value); setLinkError(""); }}
          />
          <button className="quiet-button" type="submit">{link.trim() || !state.link ? "Apply" : "Remove"}</button>
          {linkError && <p className="link-error" role="alert">{linkError}</p>}
        </form>
      )}
    </div>
  );
}
