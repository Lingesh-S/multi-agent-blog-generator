import { EditorContent, useEditor } from "@tiptap/react";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { AiEdits } from "./AiEdits";
import { api, type Draft, type NewDraft, type Source } from "./lib/api";
import { extensions } from "./lib/extensions";
import { countWords, documentToMarkdown, fileName, safeLink, wordLabel } from "./lib/markdown";
import { Saver, type SaveState } from "./lib/saver";
import { Toolbar } from "./Toolbar";

const STATE_LABELS: Record<SaveState, string> = {
  saved: "Saved", unsaved: "Saving...", saving: "Saving...", failed: "Not saved, trying again", conflict: "Not saved",
};

let lastSave: Promise<void> = Promise.resolve();

/** Lets the drafts list wait for the save that runs when an editor closes */
export function finishedSaving() {
  return lastSave;
}

export function EditorPage({ draftId, newDraft }: { draftId: string | null; newDraft: NewDraft }) {
  const [draft, setDraft] = useState<Draft | NewDraft | null>(draftId ? null : newDraft);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!draftId) return;
    setError("");
    try {
      await finishedSaving();
      setDraft(await api.getDraft(draftId));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not open this draft");
    }
  }, [draftId]);
  useEffect(() => { void load(); }, [load]);

  if (error) {
    return (
      <main className="editor-message">
        <h1>This draft could not be opened</h1>
        <p>{error}</p>
        <p><button className="quiet-button" type="button" onClick={() => void load()}>Try again</button> <a href="#/">All drafts</a></p>
      </main>
    );
  }
  if (!draft) return <main className="editor-message"><p role="status">Opening draft...</p></main>;
  return <DraftEditor draft={draft} />;
}

type Snapshot = Pick<Draft, "title" | "content" | "word_count">;

function DraftEditor({ draft }: { draft: Draft | NewDraft }) {
  const [title, setTitle] = useState(draft.title);
  const [words, setWords] = useState(draft.word_count);
  const [notice, setNotice] = useState("");
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const saved = useRef("id" in draft ? { id: draft.id, version: draft.version } : null);
  const mounted = useRef(true);
  const titleBox = useRef<HTMLTextAreaElement>(null);

  const [saver] = useState(() => new Saver<Snapshot>(async (snapshot) => {
    if (saved.current) {
      const { id, version } = saved.current;
      saved.current = { id, version: (await api.saveDraft(id, { ...snapshot, version })).version };
      return;
    }
    const { topic, sources, quality_score } = draft;
    const created = await api.createDraft({ ...snapshot, topic, sources, quality_score });
    saved.current = { id: created.id, version: created.version };
    // Same page, but a reload now opens the saved draft
    if (mounted.current) window.history.replaceState(null, "", `#/draft/${created.id}`);
  }, () => { if (mounted.current) refresh(); }));

  const editor = useEditor({
    extensions,
    content: draft.content,
    editorProps: { attributes: { "aria-label": "Article text", role: "textbox", "aria-multiline": "true" } },
    onUpdate: () => changed(),
  });
  const latestTitle = useRef(title);

  function changed() {
    const count = countWords(editor.getText({ blockSeparator: "\n" }));
    setWords(count);
    saver.queue({ title: latestTitle.current, content: editor.getJSON(), word_count: count });
  }

  const changeTitle = (value: string) => {
    latestTitle.current = value.replace(/\s*\n\s*/g, " ");
    setTitle(latestTitle.current);
    changed();
  };

  useEffect(() => {
    // Save a generated article straight away; a blank page is saved once it has text
    if (!saved.current && draft.topic) {
      changed();
      void saver.flush();
    }
    if (!draft.title) titleBox.current?.focus();
    else if (!draft.topic && !saved.current) editor.commands.focus();

    const warn = (event: BeforeUnloadEvent) => {
      if (saver.state === "saved") return;
      void saver.flush();
      event.preventDefault();
    };
    const hide = () => { if (document.visibilityState === "hidden" && saver.state !== "saved") void saver.flush(); };
    mounted.current = true;
    window.addEventListener("beforeunload", warn);
    document.addEventListener("visibilitychange", hide);
    return () => {
      mounted.current = false;
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("visibilitychange", hide);
      if (saver.state !== "saved") lastSave = saver.flush();
    };
    // Runs once per opened draft; the page remounts for another one
  }, []);

  useEffect(() => { document.title = `${title.trim() || "Untitled"} | Fieldnotes`; }, [title]);
  useEffect(() => {
    // Fit the title box to its text
    const box = titleBox.current;
    if (!box) return;
    const fit = () => {
      box.style.height = "auto";
      box.style.height = `${box.scrollHeight}px`;
    };
    fit();
    void document.fonts?.ready.then(fit);
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [title]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 2500);
    return () => clearTimeout(timer);
  }, [notice]);

  const markdown = () => documentToMarkdown(title, editor.getJSON());

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(markdown());
      setNotice("Copied as Markdown");
    } catch {
      setNotice("Copy failed");
    }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([markdown()], { type: "text/markdown;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName(title);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const remove = async () => {
    if (!window.confirm(`Delete "${title.trim() || "Untitled"}"? This cannot be undone.`)) return;
    try {
      // A save that is already running would bring the draft back
      await saver.stop();
      if (saved.current) await api.deleteDraft(saved.current.id);
      window.location.hash = "#/";
    } catch (problem) {
      saver.restart();
      setNotice(problem instanceof Error ? problem.message : "Could not delete this draft");
    }
  };

  const saveCopy = () => {
    saved.current = null;
    void saver.resume();
  };

  return (
    <main className={`editor-page${draft.sources.length ? " has-sources" : ""}`}>
      <div className="editor-column">
        <div className="editor-bar">
          <a className="text-button" href="#/">All drafts</a>
          <span className="save-state" data-state={saver.state} role="status" title={saver.state === "failed" ? saver.error : undefined}>
            {notice || (saved.current || saver.state !== "saved" ? STATE_LABELS[saver.state] : "")}
          </span>
          <div className="editor-actions">
            <button className="quiet-button" type="button" onClick={() => void copy()}>Copy</button>
            <button className="quiet-button" type="button" onClick={download}>Download</button>
            <button className="quiet-button is-danger" type="button" onClick={() => void remove()}>Delete</button>
          </div>
        </div>
        {saver.state === "failed" && <p className="form-error" role="alert">{saver.error}</p>}
        {saver.state === "conflict" && (
          <div className="form-error conflict" role="alert">
            <p>This draft was changed or deleted somewhere else, so your latest edits are not saved.</p>
            <button className="quiet-button" type="button" onClick={saveCopy}>Save mine as a new draft</button>
            <button
              className="quiet-button" type="button"
              onClick={() => { void saver.stop().then(() => window.location.reload()); }}
            >
              Discard mine and reload
            </button>
          </div>
        )}
        <Toolbar editor={editor} />
        <textarea
          ref={titleBox} className="title-input" rows={1} maxLength={300} aria-label="Title" placeholder="Title"
          value={title} onChange={(event) => changeTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            editor.commands.setTextSelection(1);
            // The focus command waits for the next frame, which would lose fast typing
            editor.view.focus();
          }}
        />
        <ul className="article-stats">
          <li>{wordLabel(words)}</li>
          <li>{Math.max(1, Math.round(words / 200))} min read</li>
          {draft.quality_score !== null && <li>Scored {Math.round(draft.quality_score * 100)}% when generated</li>}
        </ul>
        <EditorContent editor={editor} className="article-content" />
        <AiEdits editor={editor} title={title} sources={draft.sources} onNotice={setNotice} />
      </div>
      {!!draft.sources.length && <Sources sources={draft.sources} />}
    </main>
  );
}

function Sources({ sources }: { sources: Source[] }) {
  return (
    <aside className="sources" aria-labelledby="sources-title">
      <h2 id="sources-title">Research sources</h2>
      <ol>
        {sources.map((source, index) => {
          const href = source.url ? safeLink(source.url) : null;
          const name = source.title || source.url || "Source";
          return (
            <li key={index}>
              {href ? <a href={href} target="_blank" rel="noopener noreferrer">{name}</a> : name}
              {source.snippet && <span className="source-snippet">{source.snippet}</span>}
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
