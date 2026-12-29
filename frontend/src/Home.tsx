import { type FormEvent, useEffect, useRef, useState } from "react";
import { finishedSaving } from "./EditorPage";
import { IDEAS } from "./ideas";
import { api, type ArticleRequest, BLANK, type DraftSummary, type LiveArticle, type NewDraft, TONES } from "./lib/api";
import { markdownToDocument, wordLabel } from "./lib/markdown";
import { Progress } from "./Progress";

const LENGTHS = [["Short", 400], ["Medium", 700], ["Long", 1200]] as const;
const EMPTY: ArticleRequest = {
  topic: "", user_requirements: "", target_audience: "general", tone: "professional", word_count: 700,
};

function message(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function scrollPage(top: number) {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top, behavior: still ? "auto" : "smooth" });
}

export function Home({ onCreate }: { onCreate: (draft: NewDraft) => void }) {
  const [form, setForm] = useState(EMPTY);
  const [writing, setWriting] = useState<ArticleRequest | null>(null);
  const [live, setLive] = useState<LiveArticle>({ steps: [], title: "", text: "" });
  const [error, setError] = useState("");
  const abort = useRef<AbortController>(undefined);
  const topic = useRef<HTMLTextAreaElement>(null);
  const result = useRef<HTMLElement>(null);
  const errorBox = useRef<HTMLParagraphElement>(null);
  const change = (fields: Partial<ArticleRequest>) => setForm((current) => ({ ...current, ...fields }));

  useEffect(() => {
    document.title = "Fieldnotes";
    return () => abort.current?.abort();
  }, []);
  useEffect(() => {
    if (error) errorBox.current?.scrollIntoView({ block: "center" });
  }, [error]);
  useEffect(() => {
    // On small screens the form and the result are stacked
    if (writing && result.current) scrollPage(result.current.offsetTop > 200 ? result.current.offsetTop - 60 : 0);
  }, [writing]);

  const generate = async (event: FormEvent) => {
    event.preventDefault();
    const request = { ...form, target_audience: form.target_audience.trim() || "general" };
    const controller = new AbortController();
    abort.current = controller;
    setError("");
    setLive({ steps: [], title: "", text: "" });
    setWriting(request);
    try {
      const article = await api.generate(request, controller.signal, setLive);
      onCreate({
        title: article.title.slice(0, 300),
        content: markdownToDocument(article.content),
        word_count: 0,
        topic: article.topic,
        sources: article.sources,
        quality_score: article.quality_score,
      });
    } catch (problem) {
      if (!controller.signal.aborted) setError(message(problem));
      setWriting(null);
    }
  };

  const useIdea = (idea: ArticleRequest) => {
    setForm(idea);
    setError("");
    topic.current?.focus({ preventScroll: true });
    scrollPage(0);
  };

  return (
    <main className="workspace">
      <section className="composer" aria-labelledby="page-title">
        <h1 id="page-title">What should we write about?</h1>
        <form onSubmit={generate}>
          <div className="field">
            <label htmlFor="topic">Topic</label>
            <textarea
              id="topic" ref={topic} className="topic-input" rows={2} minLength={3} maxLength={200} required
              placeholder="How community solar is changing local energy"
              value={form.topic} onChange={(event) => change({ topic: event.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="requirements">Direction <span className="optional">optional</span></label>
            <textarea
              id="requirements" rows={3} maxLength={5000} placeholder="Angles to cover, or points to avoid"
              value={form.user_requirements} onChange={(event) => change({ user_requirements: event.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="audience">Audience</label>
            <input
              id="audience" maxLength={200} autoComplete="off"
              value={form.target_audience} onChange={(event) => change({ target_audience: event.target.value })}
            />
          </div>
          <fieldset className="field">
            <legend>Tone</legend>
            <div className="segments">
              {TONES.map((tone) => (
                <label key={tone}>
                  <input type="radio" name="tone" value={tone} checked={form.tone === tone} onChange={() => change({ tone })} />
                  <span>{tone[0]!.toUpperCase() + tone.slice(1)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="field">
            <label htmlFor="word-count">Length</label>
            <div className="length-row">
              <div className="number-field">
                <input
                  id="word-count" type="number" inputMode="numeric" min={100} max={5000} step={100} required
                  value={form.word_count || ""} onChange={(event) => change({ word_count: Number(event.target.value) })}
                />
                <span aria-hidden="true">words</span>
              </div>
              <div className="presets" role="group" aria-label="Common lengths">
                {LENGTHS.map(([name, words]) => (
                  <button key={name} type="button" aria-pressed={form.word_count === words} onClick={() => change({ word_count: words })}>{name}</button>
                ))}
              </div>
            </div>
          </div>
          <div className="submit-row">
            {error && <p ref={errorBox} className="form-error" role="alert">{error}</p>}
            <button className="primary-button" type="submit" disabled={writing !== null}>{writing ? "Writing..." : "Generate article"}</button>
            <button
              className="quiet-button" type="button" disabled={writing !== null}
              onClick={() => onCreate({ ...BLANK, title: form.topic.trim() })}
            >
              Write it myself
            </button>
          </div>
        </form>
      </section>

      <section ref={result} className="result" aria-label="Drafts and ideas" aria-busy={writing !== null}>
        <p className="visually-hidden" role="status">{writing ? "Writing your article. This can take a minute or more." : ""}</p>
        {writing ? <Progress request={writing} live={live} onStop={() => abort.current?.abort()} /> : (
          <div className="view">
            <Drafts />
            <section className="block">
              <h2>Start from an idea</h2>
              <p className="block-intro">Pick one to fill in the form, then change anything you like.</p>
              <ul className="rows">
                {IDEAS.map((idea) => (
                  <li key={idea.topic}>
                    <button className="row" type="button" onClick={() => useIdea(idea)}>
                      <span className="row-title">{idea.topic}</span>
                      <span className="row-detail">For {idea.target_audience}, {idea.tone}, {idea.word_count} words</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </section>
    </main>
  );
}

function Drafts() {
  const [drafts, setDrafts] = useState<DraftSummary[] | null>(null);
  const [error, setError] = useState("");

  const load = async () => {
    setError("");
    try {
      // Coming back from the editor, wait for its last save
      await finishedSaving();
      setDrafts(await api.listDrafts());
    } catch (problem) {
      setError(message(problem));
    }
  };
  useEffect(() => { void load(); }, []);

  const remove = async (draft: DraftSummary) => {
    if (!window.confirm(`Delete "${draft.title || "Untitled"}"? This cannot be undone.`)) return;
    try {
      await api.deleteDraft(draft.id);
    } catch (problem) {
      setError(message(problem));
      return;
    }
    await load();
  };

  return (
    <section className="block" aria-busy={!drafts && !error}>
      <h2>Your drafts</h2>
      {error && (
        <p className="form-error drafts-error" role="alert">
          {error} <button className="text-button" type="button" onClick={() => void load()}>Try again</button>
        </p>
      )}
      {drafts?.length === 0 && <p className="block-intro">Articles you generate or write are saved here automatically.</p>}
      {!!drafts?.length && (
        <ul className="rows drafts">
          {drafts.map((draft) => (
            <li key={draft.id}>
              <a className="row" href={`#/draft/${draft.id}`}>
                <span className="row-title">{draft.title || "Untitled"}</span>
                <span className="row-detail">
                  Edited {new Date(draft.updated_at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}, {wordLabel(draft.word_count)}
                </span>
              </a>
              <button className="row-action" type="button" aria-label={`Delete ${draft.title || "Untitled"}`} onClick={() => void remove(draft)}>Delete</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
