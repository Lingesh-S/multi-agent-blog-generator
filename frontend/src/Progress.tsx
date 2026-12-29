import { useEffect, useMemo, useState } from "react";
import type { ArticleRequest, LiveArticle } from "./lib/api";
import { markdownToHtml } from "./lib/markdown";

const NAMES: Record<string, string> = { Researcher: "Research", Writer: "Write", Editor: "Review" };
const EXPECTED = ["Researcher", "Writer", "Editor"];

function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

export function Progress({ request, live, onStop }: { request: ArticleRequest; live: LiveArticle; onStop: () => void }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const html = useMemo(() => markdownToHtml(live.text), [live.text]);
  const started = live.steps.map(({ agent, at }, index) => {
    const end = live.steps[index + 1]?.at;
    const again = live.steps.slice(0, index).some((step) => step.agent === agent);
    return {
      name: again ? (agent === "Writer" ? "Revise" : "Review again") : NAMES[agent] ?? agent,
      state: end ? "done" : "active",
      seconds: Math.max(0, ((end ?? now) - at) / 1000),
    };
  });
  const waiting = EXPECTED.filter((agent) => !live.steps.some((step) => step.agent === agent))
    .map((agent) => ({ name: NAMES[agent]!, state: "waiting", seconds: null }));

  return (
    <div className="view progress">
      <div className="progress-head">
        <ol className="stages" aria-label="Progress">
          {[...started, ...waiting].map((step, index) => (
            <li key={index} data-state={step.state} aria-current={step.state === "active" ? "step" : undefined}>
              <mark>{step.name}</mark> {step.seconds !== null && <span>{clock(step.seconds)}</span>}
            </li>
          ))}
        </ol>
        <button className="quiet-button" type="button" onClick={onStop}>Stop</button>
      </div>
      <h2 className="progress-topic">{live.title || request.topic}</h2>
      {live.text
        ? <div className="article-content"><div className="tiptap" dangerouslySetInnerHTML={{ __html: html }} /></div>
        : <p className="note">{live.steps.at(-1)?.agent === "Writer" ? "The first words appear once the model has read the sources." : "Searching the web and collecting sources."}</p>}
    </div>
  );
}
