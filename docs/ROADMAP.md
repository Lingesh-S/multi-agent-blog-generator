# Roadmap

The project is growing from a one-click article generator into a writing editor, where the writer and the agents build the post together.

**Write with AI, and see where every fact came from before you publish.**

## The problem

A model can draft a blog post in a minute, but people often cannot publish it as it is:

- **It is hard to trust.** Facts may be wrong, and checking every line can take longer than writing the post.
- **It does not sound like the writer.**
- **Fixing it is slow.** Text gets copied back and forth between a chat window and an editor.

**Who it is for:** people who publish factual posts under their own name, such as technical bloggers, students and small businesses.

## Where the project is now

- One form generates a complete article: the researcher searches the web, the writer drafts and the editor scores the draft.
- Sources are listed under the article, but claims are not linked to them.
- Every article opens in an editor. Drafts are saved automatically and can be exported as Markdown.
- Articles appear live while they are written, and selected text can be rewritten with a change you accept or reject.
- The same workflow is available from the web app, API and command line, with Ollama or OpenAI.

## What will make it stand out

Rephrasing and next-word prediction are expected in a modern editor. The difference comes from the combination:

| | Typical chatbot | This project |
| --- | --- | --- |
| Sources | May add links, checking them is up to you | Each claim is linked to its source, and unsupported ones are flagged |
| Research | Mostly stays in the chat | Stays beside the draft and is used for every edit |
| Privacy and cost | Usually online, with limits or a subscription | Can run on your own computer for free |
| Control | You prompt, it rewrites | You write, and every change needs your approval |

## Phases

| Phase | Status |
| --- | --- |
| 1. The editor | Done |
| 2. Edit selected text with AI | Done |
| 3. Next-word prediction | Planned |
| 4. Source checking | Next |
| 5. Your voice and publishing | Planned |

Suggested build order: 1, 2, 4, 3, 5. Source checking is the main reason to use this project, so it comes before next-word prediction.

### Phase 1: The editor

**Goal:** turn the result page into a real writing space.

- [x] Two ways to start: generate a full article, or write from a blank page
- [x] Generated articles open in the editor
- [x] Headings, lists and links
- [x] Autosave and a list of drafts
- [x] Copy or download as Markdown

**Technology:** React, TypeScript and Vite with Tiptap as the editor, FastAPI for the backend, SQLite for drafts.

**When finished, you can:** generate an article or start from scratch, edit it, close the page and come back to it later.

### Phase 2: Edit selected text with AI

**Goal:** improve any part without leaving the page.

- [x] Menu on selected text: rephrase, shorten, expand, change tone, fix grammar
- [x] "Add my thoughts" box that works your idea into the selected text
- [x] Old and new text shown together, with accept, reject and try again
- [x] Full articles appear as they are written, with real progress steps

**Technology:** streaming from FastAPI with server-sent events, custom Tiptap extensions for the menu and the change view.

**When finished, you can:** select a paragraph, say what you want, watch it change, and keep it or not.

### Phase 3: Next-word prediction

**Goal:** help while you type without getting in the way.

- [ ] Grey suggestion after a short pause
- [ ] Accept all of it, accept one word, or ignore it from the keyboard
- [ ] "Continue writing" adds a full paragraph
- [ ] Switch to turn suggestions off

**Technology:** a small, fast model that stays loaded, short requests that are cancelled when typing continues, and a cache.

**When finished, you can:** write from a blank page with suggestions that finish your sentences.

### Phase 4: Source checking

**Goal:** make every article safe to publish. This is what sets the project apart.

- [ ] Research panel beside the draft
- [ ] Each factual claim marked as supported, unclear or no source found
- [ ] Click a claim to see the exact source passage
- [ ] "Find a source" for lines you wrote yourself
- [ ] Your own links and PDFs as sources

**Technology:** full web page reading instead of search snippets only, an embedding model that matches claims to passages, and a new fact-checker agent.

**When finished, you can:** see which sentences are safe and which need work before you publish.

### Phase 5: Your voice and publishing

**Goal:** make it sound like you, and get it online.

- [ ] Learns your style from a few of your past posts
- [ ] Title and search description suggestions
- [ ] Version history
- [ ] Export to WordPress, Dev.to or HTML

**Technology:** a saved style profile added to prompts, and the APIs of the publishing sites.

**When finished, you can:** go from idea to published post in one place.

## Known risks

- **Speed:** predictions should appear in about half a second. This needs testing on a laptop before Phase 3 starts.
- **Quality:** small local models rephrase well but make mistakes when checking facts. The app should say "unclear" instead of guessing, with an optional cloud model for that step.
