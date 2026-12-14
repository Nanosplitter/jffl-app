"""Decide when JAI should answer, and shape the reply. No Discord connection."""

import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path

MAX_INPUT_CHARS = 500
COOLDOWN_SECONDS = 2.5
DAILY_USER_LIMIT = 40
DAILY_SERVER_LIMIT = 60
MAX_TURNS = 20
DISCORD_LIMIT = 2000
MENTION = re.compile(r"<@!?\d+>")
EMPTY_CHANNEL = "Ask a question after the mention. For example: @JAI what is the highest score in a week ever?"
EMPTY_THREAD = "Ask a follow-up about that answer."
THREAD_FULL = "This thread is full. Ask a new question in the channel."
USER_LIMIT = "You have asked a lot of questions today. Please come back tomorrow."
SERVER_LIMIT = "JAI has answered a lot of questions today. Please come back tomorrow."
COOLDOWN = "One moment before the next question."
TOO_LONG = f"Please keep questions under {MAX_INPUT_CHARS} characters."
CHART_TOO_BIG = "The chart is too large to link here. The answer above still stands."
FOLLOW_PREFIX = "jai:fu:"
BUTTON_LABEL = 80
BUTTON_ID = 100
FAILED = "Something went wrong while answering. Please try again."
BUSY = "The assistant is busy or has reached its daily limit. Please try again in a little while."
SETUP = "JAI is not set up to answer yet."


def mentions_bot(content: str, bot_id: int) -> bool:
    return f"<@{bot_id}>" in content or f"<@!{bot_id}>" in content


def question_text(content: str) -> str:
    return MENTION.sub("", content).strip()


def route(in_thread: bool, known_thread: bool, mentions: bool, question: str) -> str:
    """`new` starts a channel question. `follow` continues a JAI thread. `empty` needs a question. `ignore` is someone else talking."""
    if in_thread and known_thread:
        return "empty" if not question else "follow"
    if mentions:
        return "empty" if not question else "new"
    return "ignore"


def thread_name(question: str) -> str:
    cleaned = " ".join(question.split())
    return (cleaned[:100].strip() or "JAI")


def web_source_block(payload: dict) -> str:
    """Titles and links from a live lookup. Discord cannot render Google's suggestion HTML."""
    lines: list[str] = []
    seen: set[str] = set()
    for item in payload.get("webSources") or []:
        if not isinstance(item, dict):
            continue
        url = str(item.get("url") or "").strip()
        if not url.startswith(("http://", "https://")) or url in seen:
            continue
        seen.add(url)
        title = " ".join(str(item.get("title") or "").split()).replace("[", "").replace("]", "")[:120] or url
        lines.append(f"- [{title}]({url})")
        if len(lines) == 8:
            break
    if not lines:
        return ""
    return "Sources\n" + "\n".join(lines)


def reply_parts(payload: dict) -> list[str]:
    answer = str(payload.get("answer") or "").strip()
    parts = [answer] if answer else []
    sources = web_source_block(payload)
    if sources:
        parts.append(sources)
    return parts


def card_urls(payload: dict) -> list[str]:
    """The link is the card. Discord turns it into a preview, so the fact sentence stays off the message."""
    urls: list[str] = []
    seen: set[str] = set()
    for card in payload.get("cards") or []:
        if not isinstance(card, dict):
            continue
        url = str(card.get("url") or "").strip()
        if not url.startswith(("http://", "https://")) or url in seen:
            continue
        seen.add(url)
        urls.append(url)
    return urls


def attach_links(chunks: list[str], links: list[str], limit: int = DISCORD_LIMIT) -> list[str]:
    """Keeps each link on the first message, which is the one a new thread is opened on."""
    block = "\n".join(links).strip()
    if not block:
        return chunks
    if len(block) > limit:
        return pack_messages([*chunks, block], limit)
    if not chunks:
        return [block]
    first, rest = chunks[0], list(chunks[1:])
    if len(first) + 2 + len(block) <= limit:
        return [f"{first}\n\n{block}", *rest]
    room = limit - 2 - len(block)
    head = first[:room].rstrip()
    split = head.rfind("\n")
    if split > room // 2:
        head = head[:split].rstrip()
    tail = first[len(head):].strip()
    if tail:
        rest.insert(0, tail)
    return [f"{head}\n\n{block}", *rest]


def follow_button(question: str) -> tuple[str, str] | None:
    """A button label and the custom id that stores the question. Discord caps both."""
    text = " ".join(question.split())
    if not text:
        return None
    stored = text[: BUTTON_ID - len(FOLLOW_PREFIX)]
    label = stored if len(stored) <= BUTTON_LABEL else stored[: BUTTON_LABEL - 1].rstrip() + "…"
    return label, FOLLOW_PREFIX + stored


def follow_question(custom_id: str) -> str | None:
    if not custom_id.startswith(FOLLOW_PREFIX):
        return None
    question = custom_id[len(FOLLOW_PREFIX):].strip()
    return question or None


def lead(question: str, chunks: list[str], limit: int = DISCORD_LIMIT) -> list[str]:
    """Puts the clicked question above the answer so the thread still reads in order."""
    head = f"**{' '.join(question.split())[: BUTTON_ID - len(FOLLOW_PREFIX)]}**"
    if not chunks:
        return [head[:limit]]
    if len(head) + 2 + len(chunks[0]) <= limit:
        return [f"{head}\n\n{chunks[0]}", *chunks[1:]]
    return [head[:limit], *chunks]


def pack_messages(parts: list[str], limit: int = DISCORD_LIMIT) -> list[str]:
    chunks: list[str] = []
    current = ""

    def flush():
        nonlocal current
        if current:
            chunks.append(current)
            current = ""

    for part in parts:
        text = part.strip()
        if not text:
            continue
        if len(text) > limit:
            flush()
            if text.startswith("Chart:") or text.startswith("http://") or text.startswith("https://"):
                chunks.append(CHART_TOO_BIG)
            else:
                chunks.extend(_split_long(text, limit))
            continue
        if not current:
            current = text
        elif len(current) + 2 + len(text) <= limit:
            current = f"{current}\n\n{text}"
        else:
            flush()
            current = text
    flush()
    return chunks


def _split_long(text: str, limit: int) -> list[str]:
    chunks = []
    current = ""
    for paragraph in text.split("\n\n"):
        if len(paragraph) <= limit and (not current or len(current) + 2 + len(paragraph) <= limit):
            current = paragraph if not current else f"{current}\n\n{paragraph}"
            continue
        if current:
            chunks.append(current)
            current = ""
        if len(paragraph) <= limit:
            current = paragraph
            continue
        for index in range(0, len(paragraph), limit):
            chunks.append(paragraph[index:index + limit])
    if current:
        chunks.append(current)
    return chunks


def day_stamp(now: float) -> str:
    return datetime.fromtimestamp(now, timezone.utc).date().isoformat()


class Limits:
    def __init__(self):
        self.last: dict[str, float] = {}
        self.user_counts: dict[tuple[str, str], int] = {}
        self.server_counts: dict[str, int] = {}

    def reject(self, user_id: str, now: float, question: str, turns: int) -> str | None:
        if turns >= MAX_TURNS:
            return THREAD_FULL
        if len(question) > MAX_INPUT_CHARS:
            return TOO_LONG
        previous = self.last.get(user_id, 0)
        if now - previous < COOLDOWN_SECONDS:
            return COOLDOWN
        day = day_stamp(now)
        if self.user_counts.get((user_id, day), 0) >= DAILY_USER_LIMIT:
            return USER_LIMIT
        if self.server_counts.get(day, 0) >= DAILY_SERVER_LIMIT:
            return SERVER_LIMIT
        return None

    def mark(self, user_id: str, now: float):
        day = day_stamp(now)
        self.last[user_id] = now
        self.user_counts[(user_id, day)] = self.user_counts.get((user_id, day), 0) + 1
        self.server_counts[day] = self.server_counts.get(day, 0) + 1


class ThreadStore:
    def __init__(self, path: Path):
        self.path = path
        self.threads: dict[str, dict] = {}
        if path.exists():
            try:
                loaded = json.loads(path.read_text())
            except (OSError, json.JSONDecodeError):
                loaded = {}
            if isinstance(loaded, dict):
                self.threads = {str(key): value for key, value in loaded.items() if isinstance(value, dict)}

    def known(self, thread_id: str) -> bool:
        return thread_id in self.threads

    def get(self, thread_id: str) -> dict:
        record = self.threads.get(thread_id) or {}
        contents = record.get("contents") if isinstance(record.get("contents"), list) else []
        sources = record.get("sources") if isinstance(record.get("sources"), list) else []
        turns = record.get("turns") if isinstance(record.get("turns"), int) else 0
        return {"contents": contents, "sources": sources, "turns": turns}

    def save(self, thread_id: str, record: dict):
        self.threads[thread_id] = {
            "contents": record.get("contents") if isinstance(record.get("contents"), list) else [],
            "sources": record.get("sources") if isinstance(record.get("sources"), list) else [],
            "turns": record.get("turns") if isinstance(record.get("turns"), int) else 0,
        }
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.path.with_suffix(".json.tmp")
        temporary.write_text(json.dumps(self.threads))
        temporary.replace(self.path)


def load_env_file(path: Path):
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, value = stripped.split("=", 1)
        key = key.strip()
        if key and key not in os.environ:
            os.environ[key] = value.strip().strip('"').strip("'")


def redact(text: str) -> str:
    cleaned = re.sub(r"key=[^&\s]+", "key=redacted", text, flags=re.IGNORECASE)
    return re.sub(r"AIza[\w-]*", "redacted", cleaned)
