import { type Editor, useEditorState } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, type EditRequest, type Source, TONES } from "./lib/api";
import { markdownToHtml } from "./lib/markdown";
import { acceptReview, endReview, isReviewing, pickTarget, startReview, surroundings, type Target } from "./lib/selection";

const MAX_LENGTH = 6000;
const ACTIONS = [["rephrase", "Rephrase"], ["shorten", "Shorten"], ["expand", "Expand"], ["grammar", "Fix grammar"]] as const;

type Choice = Pick<EditRequest, "action"> & Partial<Pick<EditRequest, "tone" | "note">>;

interface Review {
  request: EditRequest;
  kind: Target["kind"];
  box: HTMLElement;
  status: "writing" | "ready" | "failed";
  text: string;
  error: string;
}

export function AiEdits({ editor, title, sources, onNotice }: {
  editor: Editor; title: string; sources: Source[]; onNotice: (text: string) => void;
}) {
  const [review, setReview] = useState<Review | null>(null);
  const abort = useRef<AbortController>(undefined);
  const marked = useEditorState({ editor, selector: ({ editor: current }) => isReviewing(current.state) });

  const update = (fields: Partial<Review>) => setReview((current) => current && { ...current, ...fields });

  const run = async (request: EditRequest) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    update({ status: "writing", text: "", error: "" });
    try {
      const text = await api.edit(request, controller.signal, (soFar) => update({ text: soFar }));
      update({ status: "ready", text });
    } catch (error) {
      if (controller.signal.aborted) return;
      update({ status: "failed", error: error instanceof Error ? error.message : "Something went wrong. Please try again." });
    }
  };

  const start = (target: Target, choice: Choice) => {
    const request: EditRequest = {
      tone: "", note: "", ...choice, text: target.markdown, title: title.slice(0, 300),
      ...surroundings(editor.state.doc, target),
      sources: sources.map(({ snippet }) => snippet?.slice(0, 500) ?? "").filter(Boolean).slice(0, 5),
    };
    const box = startReview(editor, target);
    setReview({ request, kind: target.kind, box, status: "writing", text: "", error: "" });
    void run(request);
  };

  const close = () => {
    abort.current?.abort();
    endReview(editor);
    setReview(null);
  };

  const accept = () => {
    if (review?.status !== "ready") return;
    acceptReview(editor, review.kind, review.text);
    setReview(null);
  };

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    // The author changed the text that was being edited
    if (!review || marked) return;
    abort.current?.abort();
    setReview(null);
    onNotice("Suggestion dropped, that text changed");
  }, [review, marked, onNotice]);

  return (
    <>
      <SelectionMenu editor={editor} hidden={review !== null} onChoose={start} />
      {review && createPortal(
        <ReviewBox review={review} onAccept={accept} onClose={close} onRetry={() => void run(review.request)} />,
        review.box,
      )}
    </>
  );
}

function SelectionMenu({ editor, hidden, onChoose }: {
  editor: Editor; hidden: boolean; onChoose: (target: Target, choice: Choice) => void;
}) {
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState("");
  const menu = useRef<HTMLDivElement>(null);
  const hiddenNow = useRef(hidden);
  hiddenNow.current = hidden;
  const selection = useEditorState({ editor, selector: ({ editor: current }) => `${current.state.selection.from}-${current.state.selection.to}` });
  const target = useMemo(() => pickTarget(editor.state), [editor, selection]);
  const tooLong = (target?.markdown.length ?? 0) > MAX_LENGTH;

  useEffect(() => { setWriting(false); }, [selection]);

  const choose = (choice: Choice) => {
    const current = pickTarget(editor.state, choice.action === "thoughts" || choice.action === "expand");
    if (!current) return;
    onChoose(current, choice);
    setWriting(false);
    setNote("");
  };
  const addThoughts = (event: FormEvent) => {
    event.preventDefault();
    if (note.trim()) choose({ action: "thoughts", note: note.trim() });
  };

  return (
    <BubbleMenu
      editor={editor}
      className="ai-menu-layer"
      options={{ placement: "bottom-start", offset: 10, flip: true, shift: { padding: 8 } }}
      shouldShow={({ editor: current, view, state }) => !hiddenNow.current && current.isEditable
        && (view.hasFocus() || !!menu.current?.contains(document.activeElement)) && pickTarget(state) !== null}
    >
      <div
        ref={menu} className="ai-menu" role="group" aria-label="Edit with AI"
        onKeyDown={(event) => { if (event.key === "Escape") { setWriting(false); editor.view.focus(); } }}
      >
        {tooLong ? <p>Select a shorter part to edit it with AI, up to about 1,000 words.</p> : writing ? (
          <form onSubmit={addThoughts}>
            <label htmlFor="thoughts">What should be added or changed?</label>
            <textarea
              id="thoughts" autoFocus rows={3} maxLength={2000} value={note}
              placeholder="In my experience, the first winter is the hardest"
              onChange={(event) => setNote(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) addThoughts(event); }}
            />
            <div className="ai-buttons">
              <button className="primary-button" type="submit" disabled={!note.trim()}>Work it in</button>
              <button className="quiet-button" type="button" onClick={() => setWriting(false)}>Back</button>
            </div>
          </form>
        ) : (
          <div className="ai-actions">
            {ACTIONS.map(([action, name]) => (
              <button key={action} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => choose({ action })}>{name}</button>
            ))}
            <select aria-label="Change tone" value="" onChange={(event) => choose({ action: "tone", tone: event.target.value })}>
              <option value="" disabled>Change tone</option>
              {TONES.map((tone) => <option key={tone} value={tone}>{tone[0]!.toUpperCase() + tone.slice(1)}</option>)}
            </select>
            <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => setWriting(true)}>Add my thoughts</button>
          </div>
        )}
      </div>
    </BubbleMenu>
  );
}

function ReviewBox({ review, onAccept, onClose, onRetry }: {
  review: Review; onAccept: () => void; onClose: () => void; onRetry: () => void;
}) {
  const { status, text, error } = review;
  const html = useMemo(() => markdownToHtml(text), [text]);
  return (
    <div
      role="group" aria-label="Suggested text" data-status={status} className="review-body"
      onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}
    >
      {status === "failed"
        ? <p className="form-error" role="alert">{error}</p>
        : text ? <div className="review-new" dangerouslySetInnerHTML={{ __html: html }} /> : <p className="review-wait">Writing...</p>}
      <div className="ai-buttons">
        {status === "ready" && <button className="primary-button" type="button" onClick={onAccept}>Accept</button>}
        {status !== "writing" && <button className="quiet-button" type="button" onClick={onRetry}>Try again</button>}
        <button className="quiet-button" type="button" onClick={onClose}>{status === "writing" ? "Stop" : status === "ready" ? "Reject" : "Close"}</button>
      </div>
      <p className="visually-hidden" role="status">{status === "ready" ? "The new text is ready to accept or reject." : ""}</p>
    </div>
  );
}
