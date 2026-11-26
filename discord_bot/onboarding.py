"""Build the team-role and pre-join question payload. No network calls."""

import time

from discord_bot.teams import QUESTION, role_names

VIEW_CHANNEL = 1 << 10
SEND_MESSAGES = 1 << 11
CATEGORY = 4
THREADS = {10, 11, 12}
TEXT = {0, 5}
OPTION_TITLE_LIMIT = 50
_snowflake_seq = 0


def snowflake():
    global _snowflake_seq
    _snowflake_seq += 1
    timestamp = int(time.time() * 1000) - 1_420_070_400_000
    return str((timestamp << 22) | _snowflake_seq)


def everyone_permissions(base, channel, guild_id):
    permissions = int(base)
    for overwrite in channel.get("permission_overwrites") or []:
        if overwrite.get("id") == guild_id and overwrite.get("type") == 0:
            permissions = (permissions & ~int(overwrite.get("deny") or 0)) | int(overwrite.get("allow") or 0)
    return permissions


def is_public_channel(channel, base_permissions, guild_id):
    if channel.get("type") in THREADS or channel.get("type") == CATEGORY:
        return False
    return bool(everyone_permissions(base_permissions, channel, guild_id) & VIEW_CHANNEL)


def allows_everyone_to_send(channel, base_permissions, guild_id):
    if channel.get("type") not in TEXT:
        return False
    permissions = everyone_permissions(base_permissions, channel, guild_id)
    return bool(permissions & VIEW_CHANNEL) and bool(permissions & SEND_MESSAGES)


def can_enable(channels, default_ids, base_permissions, guild_id):
    by_id = {channel["id"]: channel for channel in channels}
    chosen = [by_id[channel_id] for channel_id in default_ids if channel_id in by_id]
    senders = [channel for channel in chosen if allows_everyone_to_send(channel, base_permissions, guild_id)]
    return len(chosen) >= 7 and len(senders) >= 5


def _option_for_put(option, role_id=None):
    payload = {
        "id": option.get("id") or snowflake(),
        "title": option["title"],
        "role_ids": [role_id] if role_id else list(option.get("role_ids") or []),
        "channel_ids": list(option.get("channel_ids") or []),
    }
    description = option.get("description")
    if description:
        payload["description"] = description
    emoji = option.get("emoji") or {}
    if option.get("emoji_name") or emoji.get("name"):
        payload["emoji_id"] = option.get("emoji_id", emoji.get("id"))
        payload["emoji_name"] = option.get("emoji_name", emoji.get("name"))
        payload["emoji_animated"] = option.get("emoji_animated", emoji.get("animated", False))
    return payload


def prompt_for_put(prompt):
    return {
        "id": prompt.get("id") or snowflake(),
        "type": prompt.get("type", 0),
        "title": prompt["title"],
        "options": [_option_for_put(option) for option in prompt.get("options") or []],
        "single_select": bool(prompt.get("single_select")),
        "required": bool(prompt.get("required")),
        "in_onboarding": bool(prompt.get("in_onboarding", True)),
    }


def team_prompt(role_ids_by_name, existing=None):
    existing_options = {option["title"]: option for option in (existing or {}).get("options") or []}
    options = []
    for name in sorted(role_names(), key=str.casefold):
        if len(name) > OPTION_TITLE_LIMIT:
            raise ValueError(f"{name} is longer than Discord's {OPTION_TITLE_LIMIT}-character answer limit")
        previous = existing_options.get(name, {})
        options.append(_option_for_put({**previous, "title": name}, role_ids_by_name[name]))
    return {
        "id": (existing or {}).get("id") or snowflake(),
        "type": 1,
        "title": QUESTION,
        "options": options,
        "single_select": True,
        "required": True,
        "in_onboarding": True,
    }


def merge_prompts(existing_prompts, role_ids_by_name):
    kept = []
    previous_team = None
    for prompt in existing_prompts or []:
        if prompt.get("title") == QUESTION:
            previous_team = prompt
            continue
        kept.append(prompt_for_put(prompt))
    kept.append(team_prompt(role_ids_by_name, previous_team))
    return kept


def default_channel_ids(channels, existing_ids, base_permissions, guild_id):
    public = [channel["id"] for channel in channels if is_public_channel(channel, base_permissions, guild_id)]
    return list(dict.fromkeys([*(existing_ids or []), *public]))
