"""Stay online and answer @JAI with the same archive agent as the site.

    python3 -m discord_bot.live

The role sync stays `python3 -m discord_bot`. This process does not change roles.
"""

import asyncio
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import discord

from discord_bot.sync import load_token
from discord_bot.talk import (
    BUSY, EMPTY_CHANNEL, EMPTY_THREAD, FAILED, SETUP, THREAD_HINT,
    Limits, ThreadStore, load_env_file, mentions_bot, pack_messages, question_text, redact, reply_parts, route, thread_name,
)

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "ask-discord.ts"
STORE = Path(__file__).resolve().parent / "threads.json"
ENV_FILES = (ROOT / "functions" / ".env.local", ROOT / ".env.local")


def ask(question: str, history: dict) -> dict:
    env = os.environ.copy()
    env.pop("DISCORD_BOT_TOKEN", None)
    try:
        completed = subprocess.run(
            ["node", "--experimental-strip-types", str(SCRIPT)],
            input=json.dumps({
                "question": question,
                "contents": history.get("contents") or [],
                "sources": history.get("sources") or [],
            }),
            capture_output=True,
            text=True,
            timeout=180,
            cwd=str(ROOT),
            env=env,
            check=False,
        )
    except (subprocess.TimeoutExpired, OSError):
        return {"error": "failed"}
    if completed.returncode == 0 and completed.stdout.strip():
        try:
            payload = json.loads(completed.stdout)
        except json.JSONDecodeError:
            print(redact(completed.stderr), file=sys.stderr)
            return {"error": "failed"}
        if isinstance(payload, dict) and payload.get("answer"):
            return payload
    error = "failed"
    for line in completed.stderr.splitlines():
        if line.startswith("ERROR "):
            error = line.removeprefix("ERROR ").strip() or "failed"
            break
    print(redact(completed.stderr), file=sys.stderr)
    return {"error": error}


def failure_text(code: str) -> str:
    if code == "busy":
        return BUSY
    if code == "setup":
        return SETUP
    return FAILED


class Jai(discord.Client):
    def __init__(self):
        intents = discord.Intents.default()
        intents.message_content = True
        super().__init__(intents=intents)
        self.store = ThreadStore(STORE)
        self.limits = Limits()
        self.lock = asyncio.Lock()

    async def on_ready(self):
        print(f"JAI is online in {len(self.guilds)} server(s).")

    async def on_message(self, message: discord.Message):
        if message.author.bot or self.user is None or message.author.id == self.user.id:
            return
        in_thread = isinstance(message.channel, discord.Thread)
        thread_id = str(message.channel.id) if in_thread else ""
        known = in_thread and self.store.known(thread_id)
        mentioned = self.user in message.mentions or mentions_bot(message.content, self.user.id)
        question = question_text(message.content)
        kind = route(in_thread, known, mentioned, question)
        if kind == "ignore":
            return
        if kind == "empty":
            await message.reply(EMPTY_THREAD if known else EMPTY_CHANNEL, mention_author=False)
            return
        async with self.lock:
            await self._answer(message, kind, question, thread_id)

    async def _answer(self, message: discord.Message, kind: str, question: str, thread_id: str):
        history = self.store.get(thread_id) if kind == "follow" else {"contents": [], "sources": [], "turns": 0}
        reason = self.limits.reject(str(message.author.id), time.time(), question, history["turns"] if kind == "follow" else 0)
        if reason:
            await message.reply(reason, mention_author=False)
            return
        self.limits.mark(str(message.author.id), time.time())
        async with message.channel.typing():
            payload = await asyncio.to_thread(ask, question, history)
        if payload.get("error"):
            await message.reply(failure_text(str(payload["error"])), mention_author=False)
            return
        chunks = pack_messages(reply_parts(payload))
        if not chunks:
            await message.reply(FAILED, mention_author=False)
            return
        reply = await message.reply(chunks[0], mention_author=False)
        for extra in chunks[1:]:
            await message.channel.send(extra)
        record = {
            "contents": payload.get("contents") if isinstance(payload.get("contents"), list) else history["contents"],
            "sources": payload.get("sources") if isinstance(payload.get("sources"), list) else history["sources"],
            "turns": (history["turns"] if kind == "follow" else 0) + 1,
        }
        if kind == "follow":
            self.store.save(thread_id, record)
            return
        thread = await open_thread(reply, thread_name(question))
        if thread is None:
            await message.channel.send("I could not open a follow-up thread. Ask the next question with @JAI.")
            return
        self.store.save(str(thread.id), record)
        try:
            await thread.send(THREAD_HINT)
        except discord.HTTPException:
            return


async def open_thread(message: discord.Message, name: str):
    for minutes in (4320, 1440, 60):
        try:
            return await message.create_thread(name=name, auto_archive_duration=minutes)
        except discord.HTTPException as error:
            if error.status != 400:
                return None
    return None


def main():
    for path in ENV_FILES:
        load_env_file(path)
    token = load_token()
    Jai().run(token)


if __name__ == "__main__":
    main()
