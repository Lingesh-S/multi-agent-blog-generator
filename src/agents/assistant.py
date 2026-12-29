"""
Writing Assistant

Rewrites a selected part of an article while the author edits it.
"""

import re
from collections.abc import Iterator
from contextlib import closing

from src.tools.llm import LLMProvider

INSTRUCTIONS = {
    "rephrase": "Say the same thing in different words. Keep the meaning, the facts and roughly the length.",
    "shorten": "Make it shorter: use at most {short} words. Keep the main point and the most useful facts.",
    "expand": "Add useful detail and explanation, up to {long} words.",
    "tone": "Rewrite it in a {tone} tone. Keep the meaning, the facts and roughly the length.",
    "grammar": "Correct grammar, spelling and punctuation only. Change nothing else.",
    "thoughts": "Rewrite it so that it includes what the author says in the note below, in the author's voice.",
}

# Only these add content, so only these get the title, the surrounding text and
# the research; small models tend to copy any context into a simple rewrite
NEEDS_CONTEXT = {"expand", "thoughts"}

# Small models like to announce their answer
PREAMBLE = re.compile(
    r"^(?:(?:sure|certainly|of course|okay)\b[^\n]*[:!.]|"
    r"(?:here(?:'s|’s| is| are)|(?:the )?(?:rewritten|revised|corrected|shortened|expanded|rephrased)\b)[^\n]*:)\s*\n+",
    re.IGNORECASE,
)
QUOTES = {'"': '"', "“": "”", "'": "'"}


def clean_edit(answer: str, original: str, after: str = "") -> str:
    """Remove what a model tends to add around the text it was asked for"""
    text = PREAMBLE.sub("", answer.strip()).strip()

    # Some models carry on with a copy of the text that follows
    copied = text.find(after.strip()[:40]) if len(after.strip()) >= 40 else -1
    if copied > 0:
        text = text[:copied].strip()

    fence = re.fullmatch(r"```[\w-]*\n(.*?)\n?```", text, re.DOTALL)
    if fence and not original.lstrip().startswith("```"):
        text = fence.group(1).strip()

    closing_quote = QUOTES.get(text[:1])
    if (
        closing_quote and len(text) > 1 and text.endswith(closing_quote)
        and closing_quote not in text[1:-1] and not original.startswith(text[0])
    ):
        text = text[1:-1].strip()
    return text


class WritingAssistant:
    """Small text edits, streamed as they are written"""

    def __init__(self) -> None:
        self.llm = LLMProvider()

    def edit(
        self,
        action: str,
        text: str,
        tone: str = "",
        note: str = "",
        title: str = "",
        before: str = "",
        after: str = "",
        sources: list[str] | None = None,
    ) -> Iterator[str]:
        """
        Rewrite the text.

        Args:
            action: One of the INSTRUCTIONS
            text: The selected Markdown
            tone: Tone for the "tone" action
            note: What the author wants to add or change
            title: Article title, for context
            before: Text just before the selection
            after: Text just after the selection
            sources: Research snippets the new text may use

        Yields:
            Pieces of the new text
        """
        prompt = self._build_prompt(action, text, tone, note, title, before, after, sources or [])
        # A token is about four characters, so this leaves room to grow without
        # letting a confused model ramble
        max_tokens = min(4000, max(400, len(text) + len(note)))
        temperature = 0.1 if action == "grammar" else 0.6
        with closing(self.llm.stream(prompt, temperature=temperature, max_tokens=max_tokens)) as pieces:
            yield from pieces

    def _build_prompt(
        self, action: str, text: str, tone: str, note: str, title: str, before: str, after: str, sources: list[str]
    ) -> str:
        parts = ["You are editing one part of an article together with its author."]
        if title and action in NEEDS_CONTEXT:
            parts.append(f"ARTICLE TITLE: {title}")
        if before and action in NEEDS_CONTEXT:
            parts.append(f"TEXT BEFORE (for context, do not repeat):\n{before}")
        if after and action in NEEDS_CONTEXT:
            parts.append(f"TEXT AFTER (for context, do not repeat):\n{after}")
        if sources and action in NEEDS_CONTEXT:
            facts = "\n".join(f"- {source}" for source in sources)
            parts.append(f"RESEARCH NOTES:\n{facts}")
        parts.append(f"TEXT TO EDIT:\n{text}")

        words = len(text.split())
        task = INSTRUCTIONS[action].format(tone=tone, short=max(3, words * 6 // 10), long=max(40, words * 2))
        if note:
            task += f"\n\nAUTHOR'S NOTE:\n{note}"
        rules = [
            "Reply with the edited text only: no introduction, no explanation, no quotation marks around it.",
            "Use Markdown only where the original does, and keep its links.",
            "Do not invent facts, numbers, names or sources.",
        ]
        if action == "thoughts":
            rules.append("The point of the author's note must appear in the edited text.")
        parts.append(f"TASK: {task}")
        parts.append("RULES:\n" + "\n".join(f"- {rule}" for rule in rules))
        parts.append("Edited text:")
        return "\n\n".join(parts)
