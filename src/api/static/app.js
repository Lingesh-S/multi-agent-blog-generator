const form = document.querySelector("#generate-form");
const button = document.querySelector("#submit-button");
const result = document.querySelector(".result");
const errorMessage = document.querySelector("#form-error");
const announcer = document.querySelector("#announcer");
const wordCount = document.querySelector("#word-count");
const copyButton = document.querySelector("#copy-button");
const views = {
  empty: document.querySelector("#empty-state"),
  progress: document.querySelector("#progress"),
  article: document.querySelector("#article"),
};

const RECENT_LIMIT = 5;
const IDEAS = [
  {
    topic: "How community solar works for people who rent",
    requirements: "Explain how signing up works, typical savings and common catches",
    audience: "renters", tone: "friendly", words: 700,
  },
  {
    topic: "What small teams should know before adopting AI agents",
    requirements: "Cover costs, risks and one realistic first project",
    audience: "startup founders", tone: "professional", words: 1200,
  },
  {
    topic: "Database indexes explained with everyday examples",
    requirements: "Show when an index helps and when it slows things down",
    audience: "junior developers", tone: "technical", words: 700,
  },
  {
    topic: "Starting a balcony vegetable garden in a hot climate",
    requirements: "Focus on containers, watering and crops that cope with heat",
    audience: "first-time gardeners", tone: "casual", words: 400,
  },
];

let currentView = "empty";
let currentArticle = null;

/* Storage: the page still works when the browser blocks it */
function readStore(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(`fieldnotes.${key}`)) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeStore(key, value) {
  try {
    localStorage.setItem(`fieldnotes.${key}`, JSON.stringify(value));
  } catch { /* full or blocked */ }
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function show(name) {
  currentView = name;
  for (const [key, node] of Object.entries(views)) node.hidden = key !== name;
}

/* On small screens the form and the result are stacked */
function scrollToResult() {
  const top = result.getBoundingClientRect().top + window.scrollY;
  const stacked = top > 200;
  scrollPage(stacked ? top - 60 : 0);
}

function scrollPage(top) {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top, behavior: still ? "auto" : "smooth" });
}

/* Theme */
const themeButton = document.querySelector("#theme-button");
const systemDark = matchMedia("(prefers-color-scheme: dark)");

function savedTheme() {
  try { return localStorage.getItem("fieldnotes.theme"); } catch { return null; }
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themeButton.setAttribute("aria-label", `Switch to ${theme === "dark" ? "light" : "dark"} mode`);
  document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#181d1a" : "#ffffff";
}

themeButton.addEventListener("click", () => {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(theme);
  try { localStorage.setItem("fieldnotes.theme", theme); } catch { /* applies until reload */ }
});
systemDark.addEventListener("change", (event) => {
  if (!savedTheme()) applyTheme(event.matches ? "dark" : "light");
});
applyTheme(document.documentElement.dataset.theme);

/* Server state */
async function checkService() {
  const state = document.querySelector("#service-state");
  let online = false;
  try {
    online = (await fetch("/health")).ok;
  } catch { /* offline */ }
  const next = online ? "online" : "offline";
  if (state.dataset.state === next) return;
  state.dataset.state = next;
  state.textContent = online ? "Connected" : "Server offline";
}
checkService();
window.setInterval(checkService, 30000);

/* Length presets */
function syncPresets() {
  for (const preset of document.querySelectorAll("[data-words]")) {
    preset.setAttribute("aria-pressed", String(preset.dataset.words === wordCount.value));
  }
}
for (const preset of document.querySelectorAll("[data-words]")) {
  preset.addEventListener("click", () => {
    wordCount.value = preset.dataset.words;
    syncPresets();
  });
}
wordCount.addEventListener("input", syncPresets);
syncPresets();

/* Ideas and recent articles */
function row(title, detail, onClick) {
  const item = element("li");
  const rowButton = element("button");
  rowButton.type = "button";
  rowButton.append(element("span", title, "row-title"), element("span", detail, "row-detail"));
  rowButton.addEventListener("click", onClick);
  item.append(rowButton);
  return item;
}

function useIdea(idea) {
  form.elements.topic.value = idea.topic;
  form.elements.user_requirements.value = idea.requirements;
  form.elements.target_audience.value = idea.audience;
  form.elements.tone.value = idea.tone;
  wordCount.value = idea.words;
  syncPresets();
  errorMessage.hidden = true;
  form.elements.topic.focus({ preventScroll: true });
  scrollPage(0);
}

document.querySelector("#idea-list").append(...IDEAS.map((idea) => row(
  idea.topic,
  `For ${idea.audience}, ${idea.tone}, ${idea.words} words`,
  () => useIdea(idea),
)));

function recentArticles() {
  const saved = readStore("recent", []);
  return Array.isArray(saved) ? saved.filter((item) => item?.article?.content) : [];
}

function renderRecent() {
  const recent = recentArticles();
  document.querySelector("#recent-section").hidden = !recent.length;
  document.querySelector("#recent-list").replaceChildren(...recent.map(({ article, savedAt }) => row(
    article.title,
    [
      new Date(savedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }),
      `${article.metadata?.word_count ?? 0} words`,
    ].join(", "),
    () => {
      renderArticle(article);
      scrollToResult();
    },
  )));
}

function saveRecent(article) {
  writeStore("recent", [{ article, savedAt: Date.now() }, ...recentArticles()].slice(0, RECENT_LIMIT));
  renderRecent();
}

document.querySelector("#clear-recent").addEventListener("click", () => {
  writeStore("recent", []);
  renderRecent();
});
document.querySelector("#back-button").addEventListener("click", () => {
  show("empty");
  scrollToResult();
});
renderRecent();

/* Progress: the API answers once at the end, so steps are estimated from the last run */
let progressTimer;

function estimateStages(words) {
  const last = readStore("lastRun", null);
  if (last?.research > 0 && last?.write > 0 && last?.words > 0) {
    const scale = words / last.words;
    return { known: true, research: last.research, write: last.write * scale, review: last.review || 0 };
  }
  return { known: false, research: 5, write: 10 + words / 50, review: 6 };
}

function clock(seconds) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

function duration(seconds) {
  return seconds < 60 ? `${Math.round(seconds)} sec` : `${Math.round(seconds / 60)} min`;
}

function startProgress(payload) {
  const estimate = estimateStages(payload.word_count);
  const total = estimate.research + estimate.write + estimate.review;
  const startedAt = Date.now();
  let activeStage = "";
  document.querySelector("#progress-topic").textContent = payload.topic;

  function tick() {
    const elapsed = (Date.now() - startedAt) / 1000;
    const stage = elapsed < estimate.research ? "research"
      : elapsed < estimate.research + estimate.write || !estimate.review ? "write" : "review";
    document.querySelector("#progress-elapsed").textContent = clock(elapsed);

    let hint = "";
    if (elapsed > total * 1.5) hint = "Taking longer than expected, still working";
    else if (estimate.known) hint = `Expected around ${clock(total)}, based on your last article`;
    document.querySelector("#progress-estimate").textContent = hint;

    if (stage === activeStage) return;
    activeStage = stage;
    for (const item of document.querySelectorAll("[data-stage]")) {
      item.classList.toggle("is-active", item.dataset.stage === stage);
    }
  }

  tick();
  progressTimer = window.setInterval(tick, 1000);
}

function rememberRun(data, words) {
  const times = data.execution_time || {};
  if (!times.Researcher || !times.Writer) return;
  writeStore("lastRun", { research: times.Researcher, write: times.Writer, review: times.Editor || 0, words });
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const previousView = currentView;
  const payload = Object.fromEntries(new FormData(form).entries());
  payload.word_count = Number(payload.word_count);
  payload.target_audience = payload.target_audience.trim() || "general";

  errorMessage.hidden = true;
  result.setAttribute("aria-busy", "true");
  button.disabled = true;
  button.querySelector(".submit-label").textContent = "Writing...";
  announcer.textContent = "Writing your article. This can take a minute or more.";
  show("progress");
  startProgress(payload);
  scrollToResult();

  try {
    const response = await fetch("/api/v1/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => {
      checkService();
      throw new Error("Could not reach the server. Check that it is running, then try again.");
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(errorDetail(data));
    if (!data) throw new Error("The server returned an unreadable response.");
    renderArticle(data);
    rememberRun(data, payload.word_count);
    saveRecent(data);
    announcer.textContent = "Your article is ready.";
    document.querySelector("#article-title").focus({ preventScroll: true });
    scrollToResult();
  } catch (error) {
    show(previousView);
    announcer.textContent = "";
    errorMessage.textContent = error.message;
    errorMessage.hidden = false;
    errorMessage.scrollIntoView({ block: "center" });
  } finally {
    window.clearInterval(progressTimer);
    result.setAttribute("aria-busy", "false");
    button.disabled = false;
    button.querySelector(".submit-label").textContent = "Generate article";
  }
});

function errorDetail(data) {
  const detail = data?.detail;
  if (typeof detail === "string" && detail) return detail;
  if (Array.isArray(detail) && detail.length) {
    return detail.map((issue) => {
      const field = (issue.loc || []).filter((part) => part !== "body").join(".");
      return field ? `${field}: ${issue.msg}` : issue.msg;
    }).join("; ");
  }
  return "Generation failed. Please try again.";
}

function webUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function externalLink(text, href) {
  const link = element("a", text);
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

/* Markdown: a small subset built from text nodes, so article text is never parsed as HTML */
function inlineNodes(text) {
  const pattern = /\*\*(\S(?:.*?\S)?)\*\*|(?<![\w*])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?![\w*])|`([^`\n]+)`|\[([^\]\n]+)\]\(([^\s)]+)\)/g;
  const nodes = [];
  let position = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > position) nodes.push(text.slice(position, match.index));
    const [whole, strong, emphasis, code, label, address] = match;
    if (strong) nodes.push(element("strong", strong));
    else if (emphasis) nodes.push(element("em", emphasis));
    else if (code) nodes.push(element("code", code));
    else nodes.push(webUrl(address) ? externalLink(label, webUrl(address)) : whole);
    position = match.index + whole.length;
  }
  if (position < text.length) nodes.push(text.slice(position));
  return nodes;
}

function inlineElement(tag, text) {
  const node = element(tag);
  node.append(...inlineNodes(text));
  return node;
}

function markdownNodes(content) {
  const nodes = [];
  let paragraph = [];
  let list = null;
  let code = null;

  const endParagraph = () => {
    if (paragraph.length) nodes.push(inlineElement("p", paragraph.join("\n")));
    paragraph = [];
  };
  const addItem = (tag, text, start) => {
    endParagraph();
    if (list?.localName !== tag) {
      list = element(tag);
      if (tag === "ol" && start > 1) list.start = start;
      nodes.push(list);
    }
    list.append(inlineElement("li", text));
  };

  for (const line of content.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) {
      endParagraph();
      list = null;
      if (code) code = null;
      else {
        code = element("code", "");
        const block = element("pre");
        block.append(code);
        nodes.push(block);
      }
      continue;
    }
    if (code) {
      code.textContent += `${line}\n`;
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
    const numbered = line.match(/^\s*(\d+)[.)]\s+(.+)$/);
    const quote = line.match(/^>\s?(.*)$/);

    if (!line.trim()) endParagraph();
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) endParagraph();
    else if (bullet) addItem("ul", bullet[1]);
    else if (numbered) addItem("ol", numbered[2], Number(numbered[1]));
    else if (list && !paragraph.length && /^\s{2,}\S/.test(line)) {
      list.lastElementChild.append(" ", ...inlineNodes(line.trim()));
    } else {
      list = null;
      if (heading) {
        endParagraph();
        nodes.push(inlineElement(heading[1].length <= 2 ? "h3" : "h4", heading[2]));
      } else if (quote) {
        endParagraph();
        const last = nodes.at(-1);
        if (last?.localName === "blockquote") last.append(" ", ...inlineNodes(quote[1]));
        else nodes.push(inlineElement("blockquote", quote[1]));
      } else paragraph.push(line);
    }
  }
  endParagraph();
  return nodes;
}

function renderArticle(data) {
  currentArticle = data;
  const metadata = data.metadata || {};
  document.querySelector("#article-topic").textContent = data.topic;
  document.querySelector("#article-title").textContent = data.title;

  const stats = [`${metadata.word_count ?? 0} words`, `${metadata.estimated_reading_time ?? 1} min read`];
  if (data.quality_score != null) stats.push(`Quality ${Math.round(data.quality_score * 100)}%`);
  const seconds = Object.values(data.execution_time || {}).reduce((sum, time) => sum + time, 0);
  if (seconds >= 1) stats.push(`Written in ${duration(seconds)}`);
  document.querySelector("#article-stats").replaceChildren(...stats.map((stat) => element("li", stat)));
  document.querySelector("#article-content").replaceChildren(...markdownNodes(data.content));

  document.querySelector("#source-list").replaceChildren(...(data.sources || []).map((source) => {
    const item = element("li");
    const address = webUrl(source.url);
    item.append(address ? externalLink(source.title || source.url, address) : source.title || "Source");
    if (source.snippet) item.append(element("span", source.snippet, "source-snippet"));
    return item;
  }));
  document.querySelector("#source-section").hidden = !data.sources?.length;
  show("article");
}

copyButton.addEventListener("click", async () => {
  if (!currentArticle) return;
  try {
    await navigator.clipboard.writeText(`# ${currentArticle.title}\n\n${currentArticle.content}`);
    copyButton.textContent = "Copied";
    announcer.textContent = "Article copied.";
  } catch {
    copyButton.textContent = "Copy failed";
    announcer.textContent = "Copy failed.";
  }
  window.setTimeout(() => { copyButton.textContent = "Copy article"; }, 1500);
});
