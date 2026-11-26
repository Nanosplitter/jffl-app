"""Create team roles and the pre-join question. Safe to run again."""

import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path

from discord_bot.onboarding import can_enable, default_channel_ids, merge_prompts
from discord_bot.teams import QUESTION, role_names

API = "https://discord.com/api/v10"
TOKEN_FILE = Path(__file__).resolve().parents[1] / "functions" / ".env.local"


class DiscordError(Exception):
    def __init__(self, status, detail):
        super().__init__(f"Discord returned {status}: {detail}")
        self.status = status


def load_token():
    env = os.environ.get("DISCORD_BOT_TOKEN", "").strip()
    if env:
        return env.removeprefix("Bot ").strip()
    if not TOKEN_FILE.exists():
        raise SystemExit("DISCORD_BOT_TOKEN is not set and functions/.env.local is missing")
    for line in TOKEN_FILE.read_text().splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, value = stripped.split("=", 1)
        if key.strip() == "DISCORD_BOT_TOKEN":
            token = value.strip().strip('"').strip("'").removeprefix("Bot ").strip()
            if token:
                return token
    raise SystemExit("DISCORD_BOT_TOKEN is missing from functions/.env.local")


class Client:
    def __init__(self, token):
        self.token = token

    def call(self, method, path, body=None):
        data = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(
            API + path,
            data=data,
            method=method,
            headers={
                "Authorization": f"Bot {self.token}",
                "Content-Type": "application/json",
                "User-Agent": "JFFL (https://jffl-live-colin.web.app, 1.0)",
                "X-Audit-Log-Reason": "JFFL team roles and pre-join question",
            },
        )
        for attempt in range(4):
            try:
                with urllib.request.urlopen(request, timeout=30) as response:
                    raw = response.read().decode()
                    return json.loads(raw) if raw else None
            except urllib.error.HTTPError as error:
                detail = error.read().decode(errors="replace")
                if error.code == 429 and attempt < 3:
                    time.sleep(_retry_after(detail))
                    continue
                raise DiscordError(error.code, detail) from None
        raise DiscordError(429, "rate limit persisted")


def _retry_after(detail):
    try:
        return float(json.loads(detail).get("retry_after") or 1) + 0.1
    except (json.JSONDecodeError, TypeError, ValueError):
        return 1


def guild_for(client):
    guilds = client.call("GET", "/users/@me/guilds") or []
    matches = [guild for guild in guilds if guild.get("name", "").casefold() == "jffl"]
    if len(matches) == 1:
        return matches[0]
    names = ", ".join(guild.get("name", "unnamed") for guild in guilds) or "none"
    raise SystemExit(f"Expected one server named JFFL. The bot is in: {names}")


def ensure_roles(client, guild_id):
    wanted = role_names()
    current = client.call("GET", f"/guilds/{guild_id}/roles") or []
    by_name = {role["name"]: role for role in current}
    created, updated = [], []
    for name in wanted:
        role = by_name.get(name)
        if role is None:
            role = client.call("POST", f"/guilds/{guild_id}/roles", {
                "name": name,
                "permissions": "0",
                "color": 0,
                "hoist": False,
                "mentionable": True,
            })
            created.append(name)
            time.sleep(0.35)
        elif role.get("hoist") or not role.get("mentionable"):
            role = client.call("PATCH", f"/guilds/{guild_id}/roles/{role['id']}", {
                "hoist": False,
                "mentionable": True,
            })
            updated.append(name)
            time.sleep(0.35)
        by_name[name] = role
    return {name: by_name[name]["id"] for name in wanted}, created, updated


def sync_question(client, guild_id, role_ids):
    guild = client.call("GET", f"/guilds/{guild_id}")
    channels = client.call("GET", f"/guilds/{guild_id}/channels") or []
    onboarding = client.call("GET", f"/guilds/{guild_id}/onboarding") or {}
    roles = guild.get("roles") or client.call("GET", f"/guilds/{guild_id}/roles") or []
    everyone = next(role for role in roles if role["id"] == guild_id)
    base = everyone.get("permissions") or "0"
    channel_ids = default_channel_ids(channels, onboarding.get("default_channel_ids"), base, guild_id)
    ready = can_enable(channels, channel_ids, base, guild_id)
    payload = {
        "prompts": merge_prompts(onboarding.get("prompts"), role_ids),
        "default_channel_ids": channel_ids,
        "enabled": ready or bool(onboarding.get("enabled")),
        "mode": onboarding.get("mode", 0),
    }
    try:
        saved = client.call("PUT", f"/guilds/{guild_id}/onboarding", payload)
    except DiscordError as error:
        if error.status != 400 or not payload["enabled"]:
            raise
        payload["enabled"] = False
        saved = client.call("PUT", f"/guilds/{guild_id}/onboarding", payload)
    if not saved.get("enabled"):
        print("The question is saved. Discord will not show it until onboarding is on.")
        print("That needs at least 7 default channels, including 5 where @everyone can send messages.")
    return saved


def main():
    client = Client(load_token())
    guild = guild_for(client)
    role_ids, created, updated = ensure_roles(client, guild["id"])
    saved = sync_question(client, guild["id"], role_ids)
    team = next(prompt for prompt in saved.get("prompts") or [] if prompt.get("title") == QUESTION)
    print(f"Server: {guild['name']}")
    print(f"Roles created: {len(created)}")
    if created:
        print("  " + ", ".join(created))
    print(f"Roles updated: {len(updated)}")
    print(f"Question: {team['title']} ({len(team.get('options') or [])} teams, dropdown)")
    print(f"Onboarding enabled: {bool(saved.get('enabled'))}")
    return 0
