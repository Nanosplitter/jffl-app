"""Stay online and answer @JAI with the same archive agent as the site.

    python3 -m discord_bot.live

The role sync stays `python3 -m discord_bot`. This process does not change roles.
"""

import asyncio
import base64
import io
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import discord

from discord_bot.sync import load_token
from discord_bot.talk import (
    BUSY, EMPTY_CHANNEL, EMPTY_THREAD, FAILED, SETUP,
    Limits, ThreadStore, attach_links, card_urls, follow_button, lead, load_env_file, mentions_bot, pack_messages, question_text, redact, reply_parts, route, thread_name,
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
            for line in completed.stderr.splitlines():
                if line.startswith("live:"):
                    print(redact(line), flush=True)
            return payload
    error = "failed"
    for line in completed.stderr.splitlines():
        if line.startswith("ERROR "):
            error = line.removeprefix("ERROR ").strip() or "failed"
            break
    print(redact(completed.stderr), file=sys.stderr)
    return {"error": error}


def remembered(payload: dict, history: dict, kind: str) -> dict:
    return {
        "contents": payload.get("contents") if isinstance(payload.get("contents"), list) else history["contents"],
        "sources": payload.get("sources") if isinstance(payload.get("sources"), list) else history["sources"],
        "turns": (history["turns"] if kind == "follow" else 0) + 1,
    }


def failure_text(code: str) -> str:
    if code == "busy":
        return BUSY
    if code == "setup":
        return SETUP
    return FAILED


def chart_files(payload: dict) -> list[discord.File]:
    files: list[discord.File] = []
    charts = payload.get("charts") if isinstance(payload.get("charts"), list) else []
    for index, chart in enumerate(charts[:3]):
        if not isinstance(chart, dict) or not isinstance(chart.get("png"), str):
            continue
        try:
            raw = base64.b64decode(chart["png"], validate=True)
        except ValueError:
            continue
        if not raw.startswith(b"\x89PNG"):
            continue
        title = str(chart.get("title") or "chart")
        stem = "".join(char.lower() if char.isalnum() else "-" for char in title)
        while "--" in stem:
            stem = stem.replace("--", "-")
        stem = stem.strip("-")[:40] or "chart"
        name = f"{stem}.png" if index == 0 else f"{stem}-{index + 1}.png"
        files.append(discord.File(io.BytesIO(raw), filename=name))
    return files


def follow_view(questions: object) -> discord.ui.View | None:
    if not isinstance(questions, list):
        return None
    view = discord.ui.View(timeout=None)
    seen: set[str] = set()
    row = 0
    for item in questions:
        built = follow_button(str(item))
        if built is None or built[1] in seen:
            continue
        seen.add(built[1])
        view.add_item(FollowUpButton(str(item), row=row))
        row += 1
        if row == 3:
            break
    return view if view.children else None


class FollowUpButton(discord.ui.DynamicItem[discord.ui.Button], template=r"jai:fu:(?P<question>.+)"):
    """A suggested question. The question rides in the button id so a restart can still ask it."""

    def __init__(self, question: str, *, row: int = 0):
        built = follow_button(question)
        if built is None:
            raise ValueError("A follow-up button needs a question.")
        label, custom_id = built
        super().__init__(
            discord.ui.Button(label=label, style=discord.ButtonStyle.secondary, custom_id=custom_id),
            row=row,
        )
        self.question = custom_id.removeprefix("jai:fu:")

    @classmethod
    async def from_custom_id(cls, interaction: discord.Interaction, item: discord.ui.Button, match: re.Match[str]):
        return cls(match["question"])

    async def callback(self, interaction: discord.Interaction):
        client = interaction.client
        if isinstance(client, Jai):
            await client.pressed(interaction, self.question)


class Jai(discord.Client):
    def __init__(self):
        intents = discord.Intents.default()
        intents.message_content = True
        super().__init__(intents=intents)
        self.store = ThreadStore(STORE)
        self.limits = Limits()
        self.lock = asyncio.Lock()

    async def setup_hook(self):
        self.add_dynamic_items(FollowUpButton)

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
        sent, rest = await self._deliver(message.channel, payload, reply_to=message, attach_buttons=kind == "follow")
        if sent is None:
            return
        record = remembered(payload, history, kind)
        if kind == "follow":
            for extra in rest:
                await message.channel.send(extra)
            self.store.save(thread_id, record)
            return
        thread = await open_thread(sent, thread_name(question))
        if thread is None:
            for extra in rest:
                await message.channel.send(extra)
            await message.channel.send("I could not open a follow-up thread. Ask the next question with @JAI.")
            return
        for extra in rest:
            await thread.send(extra)
        self.store.save(str(thread.id), record)
        view = follow_view(payload.get("followUps"))
        if view is None:
            return
        try:
            await thread.send(view=view)
        except discord.HTTPException:
            return

    async def pressed(self, interaction: discord.Interaction, question: str):
        channel = interaction.channel
        user = interaction.user
        if user is None or not isinstance(channel, discord.Thread) or not self.store.known(str(channel.id)):
            await interaction.response.send_message("Ask that again with @JAI.", ephemeral=True)
            return
        thread_id = str(channel.id)
        history = self.store.get(thread_id)
        reason = self.limits.reject(str(user.id), time.time(), question, history["turns"])
        if reason:
            await interaction.response.send_message(reason, ephemeral=True)
            return
        await interaction.response.defer(thinking=True)
        async with self.lock:
            history = self.store.get(thread_id)
            reason = self.limits.reject(str(user.id), time.time(), question, history["turns"])
            if reason:
                await interaction.followup.send(reason, ephemeral=True)
                return
            self.limits.mark(str(user.id), time.time())
            payload = await asyncio.to_thread(ask, question, history)
            if payload.get("error"):
                await interaction.followup.send(failure_text(str(payload["error"])))
                return
            _sent, rest = await self._deliver(channel, payload, interaction=interaction, question=question, attach_buttons=True)
            for extra in rest:
                await channel.send(extra)
            self.store.save(thread_id, remembered(payload, history, "follow"))

    async def _deliver(
        self,
        channel: discord.abc.Messageable,
        payload: dict,
        *,
        reply_to: discord.Message | None = None,
        interaction: discord.Interaction | None = None,
        question: str | None = None,
        attach_buttons: bool = False,
    ):
        chunks = pack_messages(reply_parts(payload))
        if question:
            chunks = lead(question, chunks)
        chunks = attach_links(chunks, card_urls(payload))
        if not chunks:
            if interaction is not None:
                await interaction.followup.send(FAILED)
            elif reply_to is not None:
                await reply_to.reply(FAILED, mention_author=False)
            return None, []
        extras: dict = {}
        files = chart_files(payload)
        view = follow_view(payload.get("followUps")) if attach_buttons else None
        if files:
            extras["files"] = files
        if view is not None:
            extras["view"] = view
        if interaction is not None:
            sent = await interaction.followup.send(chunks[0], wait=True, **extras)
        elif reply_to is not None:
            sent = await reply_to.reply(chunks[0], mention_author=False, **extras)
        else:
            sent = await channel.send(chunks[0], **extras)
        return sent, chunks[1:]


async def open_thread(message: discord.Message, name: str):
    for minutes in (4320, 1440, 60):
        try:
            return await message.create_thread(name=name, auto_archive_duration=minutes)
        except discord.HTTPException as error:
            if error.status != 400:
                return None
    return None


def report_live_season():
    """Log whether the host can read a public league snapshot. Never prints a key."""
    project = os.environ.get("VITE_FIREBASE_PROJECT_ID", "").strip().strip('"').strip("'")
    key = os.environ.get("VITE_FIREBASE_API_KEY", "").strip().strip('"').strip("'")
    if not project or not key:
        print("Live season: firebase config missing", flush=True)
        return
    url = "https://firestore.googleapis.com/v1/projects/{0}/databases/%28default%29/documents/publicLeagues/premier".format(project)
    request = urllib.request.Request(url, headers={"X-Goog-Api-Key": key})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            print("Live season: premier HTTP {0}".format(response.status), flush=True)
    except urllib.error.HTTPError as error:
        print("Live season: premier HTTP {0}".format(error.code), flush=True)
    except Exception as error:
        print("Live season: premier unreachable ({0})".format(type(error).__name__), flush=True)


def main():
    for path in ENV_FILES:
        load_env_file(path)
    report_live_season()
    token = load_token()
    Jai().run(token)


if __name__ == "__main__":
    main()
