"""Big plays for rostered starters, read from ESPN's NFL play-by-play.

One public request per NFL game returns every play with the athletes in it.
ESPN fantasy player ids are the same as its athlete ids, so a play is matched to a
starter by id, and to a D/ST by the defending team. Points for each play come from
the replay scoring, the change in that player's running total across the play.
"""
from concurrent.futures import ThreadPoolExecutor

import requests

from score_replay import _defense_for, _held, _roles, _team, _unix, counted_yards, score_plays

PLAYS_URL = "https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/{id}/competitions/{id}/plays"
BIG_GAIN = 25
CAP = 400
FETCH_WORKERS = 8

OFFENSE_ROLES = ("passer", "receiver", "rusher", "scorer", "kicker", "returner", "fumbler", "patScorer", "patPasser")


def fetch_game_plays(event_id, get=None):
    """Every play of one NFL game, oldest first. At most two pages."""
    get = get or (lambda url, params: requests.get(url, params=params, timeout=(3, 15)))
    plays = []
    page = 1
    while page <= 2:
        response = get(PLAYS_URL.format(id=event_id), {"limit": 300, "page": page})
        response.raise_for_status()
        payload = response.json()
        if not isinstance(payload, dict):
            raise ValueError("Unexpected ESPN play-by-play response")
        plays.extend(item for item in payload.get("items") or [] if isinstance(item, dict) and item.get("type"))
        if page >= (payload.get("pageCount") or 1):
            break
        page += 1
    return plays


def _kind(play):
    kind = (play.get("type") or {}).get("text") if isinstance(play.get("type"), dict) else ""
    return kind if isinstance(kind, str) else ""


def _text(play):
    for key in ("shortText", "text"):
        value = play.get(key)
        if isinstance(value, str) and value.strip():
            return " ".join(value.split())[:160]
    return ""


def _label(kind, scoring):
    if "Safety" in kind:
        return "safety"
    if scoring and "Touchdown" in kind:
        return "td"
    if kind == "Field Goal Good":
        return "fg"
    if "Interception" in kind or "Fumble Recovery (Opponent)" in kind or kind == "Sack Opp Fumble Recovery":
        return "turnover"
    return "gain"


def _change(timeline, when):
    if not timeline:
        return None
    after = _held(timeline, when)
    before = _held(timeline, when - 1)
    if after is None:
        return None
    return round(after - (before or 0), 2)


def game_plays(plays, teams, kickoff=None, home_id=None, away_id=None):
    """The plays worth calling out in one game, with who was in them and what each scored.

    `teams` maps ESPN team ids to roster abbreviations.
    """
    scored = score_plays(plays, teams, kickoff=kickoff, home_id=home_id, away_id=away_id)
    players, defenses = scored["players"], scored["defenses"]
    rows = []
    abbrs = {abbr: {} for abbr in teams.values()}
    for play in plays:
        when = _unix(play.get("wallclock"))
        if when is None or play.get("isPenalty") and "No Play" in (play.get("text") or ""):
            continue
        kind = _kind(play)
        scoring = bool(play.get("scoringPlay"))
        turnover = "Interception" in kind or "Fumble Recovery (Opponent)" in kind or kind == "Sack Opp Fumble Recovery"
        yards = counted_yards(play)
        big = kind in ("Pass Reception", "Rush") and yards is not None and yards >= BIG_GAIN
        safety = "Safety" in kind
        if not (scoring or turnover or big or safety):
            continue
        if kind in ("Extra Point Good", "Two-Point Conversion"):
            continue
        roles = _roles(play)
        offense = teams.get(_team(play.get("team")) or "")
        athletes = {}
        acted = {}
        for role in OFFENSE_ROLES:
            for athlete in roles.get(role, []):
                change = _change(players.get(athlete), when)
                if athlete not in athletes and change is not None and change != 0:
                    athletes[athlete] = change
                    acted[athlete] = role
        defense = _defense_for(kind, offense, abbrs) if (turnover or safety or "Return" in kind) else None
        defending = {}
        if defense:
            change = _change(defenses.get(defense), when)
            if change:
                defending[defense] = change
        if not athletes and not defending:
            continue
        rows.append({
            "play": str(play.get("id") or when),
            "t": when,
            "kind": _label(kind, scoring),
            "text": _text(play),
            "yards": yards,
            "how": "interception" if "Interception" in kind else "fumble" if turnover else "return" if "Return" in kind else "kick" if "Field Goal" in kind else "pass" if "Pass" in kind else "rush" if "Rush" in kind else None,
            "athletes": athletes,
            "roles": acted,
            "defenses": defending,
        })
    return rows


def roster_events(game_id, rows, roster):
    """One event per starter in each play. A D/ST matches its own team's defensive plays."""
    starters = [player for player in (roster or {}).get("players") or [] if isinstance(player, dict) and player.get("group") == "starter"]
    by_id = {}
    defenses = {}
    for player in starters:
        if player.get("position") == "D/ST" or player.get("slot") == "D/ST":
            defenses.setdefault(player.get("proTeam"), []).append(player)
        else:
            by_id.setdefault(str(player.get("id")), []).append(player)
    events = []
    for row in rows:
        roles = row.get("roles") or {}
        matches = [(player, points, roles.get(athlete)) for athlete, points in row["athletes"].items() for player in by_id.get(athlete, [])]
        matches += [(player, points, "defense") for abbr, points in row["defenses"].items() for player in defenses.get(abbr, [])]
        for player, points, role in matches:
            events.append({
                "game": str(game_id),
                "play": row["play"],
                "t": row["t"],
                "teamId": str(player.get("teamId")),
                "playerId": str(player.get("id")),
                "name": player.get("name") if isinstance(player.get("name"), str) else "",
                "position": player.get("position") if isinstance(player.get("position"), str) else "",
                "proTeam": player.get("proTeam") if isinstance(player.get("proTeam"), str) else "",
                "points": points,
                "kind": row["kind"],
                "role": role,
                "yards": row.get("yards"),
                "how": row.get("how"),
                "text": row["text"],
                "parts": [],
            })
    return events


def collect_events(previous, games, roster, plays_for, cache):
    """This week's big plays for one league.

    A game in progress is read again each time. A finished game is read once and then kept.
    A read that fails keeps what was saved for that game. Returns (events, finished game ids), or None
    when nothing could be read.
    """
    kept = previous.get("events") if isinstance(previous, dict) and isinstance(previous.get("events"), list) else []
    done = set(previous.get("playsFinal") or []) if isinstance(previous, dict) else set()
    if not isinstance(games, dict):
        return None
    targets = {}
    for game in games.values():
        if not isinstance(game, dict) or game.get("state") not in ("in", "post"):
            continue
        event_id = game.get("eventId")
        if not isinstance(event_id, str) or (game.get("state") == "post" and event_id in done):
            continue
        targets[event_id] = game
    if not targets:
        return None
    missing = [event_id for event_id in targets if event_id not in cache]
    fetched = {}
    if missing:
        # Download every game at once. One at a time ran past the refresh time limit on busy Sundays.
        def read(event_id):
            try:
                return plays_for(event_id)
            except Exception:
                return None

        with ThreadPoolExecutor(max_workers=min(FETCH_WORKERS, len(missing))) as pool:
            fetched = dict(zip(missing, pool.map(read, missing)))
    fresh = {}
    for event_id, game in targets.items():
        if event_id not in cache:
            try:
                plays = fetched.get(event_id)
                if plays is None:
                    raise ValueError("Play-by-play unavailable")
                teams = game.get("teamIds") if isinstance(game.get("teamIds"), dict) else {}
                cache[event_id] = game_plays(plays, teams, game.get("kickoff"), game.get("homeId"), game.get("awayId"))
            except Exception:
                cache[event_id] = None
        if cache[event_id] is None:
            continue
        fresh[event_id] = roster_events(event_id, cache[event_id], roster)
        if game.get("state") == "post":
            done.add(event_id)
    if not fresh:
        return None
    events = [row for row in kept if isinstance(row, dict) and row.get("game") not in fresh]
    for rows in fresh.values():
        events.extend(rows)
    events.sort(key=lambda row: (row.get("t") or 0, row.get("play") or ""))
    return events[-CAP:], sorted(done)
