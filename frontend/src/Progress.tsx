import { useEffect, useState } from "react";
import type { Article, ArticleRequest } from "./lib/api";
import { readStore, writeStore } from "./lib/storage";

interface LastRun { research: number; write: number; review: number; words: number }

const STAGES = [
  { id: "research", name: "Research", detail: "Searching the web and collecting sources" },
  { id: "write", name: "Write", detail: "Drafting the article and its title" },
  { id: "review", name: "Review", detail: "Scoring the draft, and revising it if the score is low" },
];

/** The API answers once at the end, so steps are estimated from the last run */
function estimate(words: number) {
  const last = readStore<LastRun>("lastRun");
  if (last && last.research > 0 && last.write > 0 && last.words > 0) {
    return { known: true, research: last.research, write: last.write * (words / last.words), review: last.review || 0 };
  }
  return { known: false, research: 5, write: 10 + words / 50, review: 6 };
}

export function rememberRun(article: Article, words: number) {
  const { Researcher, Writer, Editor } = article.execution_time;
  if (Researcher && Writer) writeStore("lastRun", { research: Researcher, write: Writer, review: Editor ?? 0, words });
}

function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

export function Progress({ request }: { request: ArticleRequest }) {
  const [plan] = useState(() => estimate(request.word_count));
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    const timer = setInterval(() => setElapsed((Date.now() - startedAt) / 1000), 1000);
    return () => clearInterval(timer);
  }, []);

  const total = plan.research + plan.write + plan.review;
  const active = elapsed < plan.research ? "research"
    : elapsed < plan.research + plan.write || !plan.review ? "write" : "review";
  let hint = "";
  if (elapsed > total * 1.5) hint = "Taking longer than expected, still working";
  else if (plan.known) hint = `Expected around ${clock(total)}, based on your last article`;

  return (
    <div className="view progress">
      <p className="progress-label">Writing your article</p>
      <h2 className="progress-topic">{request.topic}</h2>
      <div className="progress-bar" aria-hidden="true"><span /></div>
      <p className="progress-time"><span className="progress-elapsed">{clock(elapsed)}</span> <span>{hint}</span></p>
      <ol className="stages">
        {STAGES.map((stage) => (
          <li key={stage.id} className={stage.id === active ? "is-active" : undefined}>
            <strong><mark>{stage.name}</mark></strong><span>{stage.detail}</span>
          </li>
        ))}
      </ol>
      <p className="note">The highlighted step is an estimate. Keep this page open; the article opens in the editor when it is ready.</p>
    </div>
  );
}
