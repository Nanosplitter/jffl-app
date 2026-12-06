"""The only ESPN boundary. No cookies, identity fields, or provider writes."""
import json
import logging
import math
import time
from datetime import datetime, timezone
from urllib.parse import urlsplit

import requests
from espn_api.football import League
from espn_api.football.player import Player
from espn_api.football.constant import PLAYER_STATS_MAP, POSITION_MAP, PRO_TEAM_MAP
from espn_api.requests.espn_requests import EspnFantasyRequests

from roster_weeks import split_roster

from league_config import LEAGUES, SEASON

# Raw stat IDs avoid collisions in the library's labels (e.g. yards vs yards/game).
STAT_NAMES = {
    "0": "Pass attempts", "1": "Completions", "3": "Pass yards", "4": "Pass TD",
    "20": "Interceptions", "23": "Rush attempts", "24": "Rush yards", "25": "Rush TD",
    "41": "Receptions", "42": "Rec yards", "43": "Rec TD", "58": "Targets",
    "68": "Fumbles", "72": "Fumbles lost", "83": "Field goals", "86": "Extra points",
    "94": "Defensive TD", "95": "Defensive INT", "96": "Fumble recoveries",
    "98": "Safeties", "99": "Sacks", "120": "Points allowed", "127": "Yards allowed",
}

# Scoring-rule ids that are not player counting stats. Kept separate so a
# 25-yard passing bundle does not show up as a player stat.
SCORING_STAT_NAMES = {
    "8": "Every 25 pass yards", "19": "Pass 2-pt conversion",
    "26": "Rush 2-pt conversion", "28": "Every 10 rush yards",
    "44": "Rec 2-pt conversion", "48": "Every 10 rec yards",
    "77": "Field goals 40-49", "80": "Field goals under 40",
    "198": "Field goals 50-59", "201": "Field goals 60+",
    "205": "Defensive 2-pt return", "206": "2-pt return", "209": "1-pt safety",
    "89": "0 points allowed", "90": "1-6 points allowed", "91": "7-13 points allowed",
    "92": "14-17 points allowed", "121": "18-21 points allowed", "122": "22-27 points allowed",
    "123": "28-34 points allowed", "124": "35-45 points allowed", "125": "46+ points allowed",
    "128": "Under 100 yards allowed", "129": "100-199 yards allowed", "130": "200-299 yards allowed",
    "131": "300-349 yards allowed", "132": "350-399 yards allowed", "133": "400-449 yards allowed",
    "134": "450-499 yards allowed", "135": "500-549 yards allowed", "136": "550+ yards allowed",
}


def number(value):
    if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value):
        return round(value, 2)
    return None


def now_iso():
    return datetime.now(timezone.utc).isoformat()


IMAGE_EXTENSIONS = (".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg", ".avif")


def espn_image_url(value):
    """A public https image. ESPN hosts, or a custom logo ESPN already displays."""
    if not isinstance(value, str) or len(value) > 2048:
        return None
    try:
        parsed = urlsplit(value)
        host = (parsed.hostname or "").lower()
    except ValueError:
        return None
    if parsed.scheme != "https" or not host or parsed.username or parsed.password:
        return None
    trusted_host = any(host == suffix[1:] or host.endswith(suffix)
                       for suffix in (".espn.com", ".espncdn.com", ".espn.net"))
    image = parsed.path.lower().endswith(IMAGE_EXTENSIONS)
    return value if trusted_host or image else None


class BoundedRequests(EspnFantasyRequests):
    def __init__(self, league_id, year):
        super().__init__(sport="nfl", year=year, league_id=league_id)
        self.session = requests.Session()
        self.deadline = time.monotonic() + 42
        self.raw_players = {}
        self.raw_settings = {}
        self.raw_matchups = []
        self.raw_schedule = {}
        self.raw_teams = {}

    def _request(self, endpoint, params=None, headers=None, league_response=False):
        for attempt in range(2):
            remaining = self.deadline - time.monotonic()
            if remaining < 1:
                raise TimeoutError("ESPN refresh deadline exceeded")
            response = self.session.get(endpoint, params=params, headers=headers,
                                        timeout=(min(3, remaining), min(10, remaining)))
            if response.status_code in (429, 500, 502, 503, 504) and attempt == 0:
                retry_after = response.headers.get("Retry-After", "0")
                try:
                    delay = float(retry_after)
                except ValueError:
                    delay = 2  # Do not immediately replay an unknown retry window.
                if delay > 1:
                    response.raise_for_status()
                time.sleep(max(0, delay))
                continue
            response.raise_for_status()
            data = response.json()
            if isinstance(data, list) and league_response:
                if len(data) != 1:
                    raise ValueError("Unexpected ESPN league response")
                data = data[0]
            if not isinstance(data, (dict, list)):
                raise ValueError("Unexpected ESPN response shape")
            if isinstance(data, dict):
                self._capture(data)
            return data
        raise RuntimeError("ESPN request failed")

    def _capture(self, data):
        if "schedule" in data:
            self.raw_matchups = data["schedule"]
            for matchup in data['schedule']:
                if 'id' in matchup:
                    self.raw_schedule[str(matchup['id'])] = matchup
        if "settings" in data:
            self.raw_settings = {**self.raw_settings, **data["settings"]}
        entries = []
        for team in data.get("teams", []):
            if 'id' in team:
                self.raw_teams[str(team['id'])] = {**self.raw_teams.get(str(team['id']), {}), **team}
            entries.extend(team.get("roster", {}).get("entries", []))
        for matchup in data.get("schedule", []):
            for side in ("home", "away"):
                entries.extend(matchup.get(side, {}).get("rosterForCurrentScoringPeriod", {}).get("entries", []))
        for entry in entries:
            player = entry.get("playerPoolEntry", {}).get("player", {})
            if "id" in player:
                key = str(player["id"])
                prior = self.raw_players.get(key, {})
                merged = {**prior, **player}
                # Box-score entries may omit cumulative stats; merge rather than discard.
                stats = {(s.get("scoringPeriodId"), s.get("statSourceId"), s.get("statSplitTypeId")): s
                         for s in prior.get("stats", [])}
                stats.update({(s.get("scoringPeriodId"), s.get("statSourceId"), s.get("statSplitTypeId")): s
                              for s in player.get("stats", [])})
                merged["stats"] = list(stats.values())
                self.raw_players[key] = merged

    def league_get(self, params=None, headers=None, extend=""):
        return self._request(self.LEAGUE_ENDPOINT + extend, params, headers, league_response=True)

    def scoring_period_schedule(self, week, matchup_period):
        """One matchup request for a past week. The season schedule used for team scores stays intact."""
        params = {"view": ["mMatchupScore", "mScoreboard"], "scoringPeriodId": week}
        filters = {"schedule": {"filterMatchupPeriodIds": {"value": [matchup_period]}}}
        saved_matchups, saved_schedule = self.raw_matchups, dict(self.raw_schedule)
        try:
            data = self.league_get(params=params, headers={"x-fantasy-filter": json.dumps(filters)})
        finally:
            self.raw_matchups = saved_matchups
            self.raw_schedule = saved_schedule
        schedule = data.get("schedule") if isinstance(data, dict) else None
        return schedule if isinstance(schedule, list) else []

    def get(self, params=None, headers=None, extend=""):
        return self._request(self.ENDPOINT + extend, params, headers)


def source_stat(raw, period, source):
    return next((s for s in raw.get("stats", [])
                 if s.get("seasonId") == SEASON and s.get("scoringPeriodId") == period
                 and s.get("statSourceId") == source and s.get("statSplitTypeId") != 2), {})


def breakdown(stat):
    return {label: number(stat["stats"][key]) for key, label in STAT_NAMES.items()
            if key in stat.get("stats", {}) and number(stat["stats"][key]) is not None}


_LINE_ORDER = {key: index for index, key in enumerate([*STAT_NAMES, *SCORING_STAT_NAMES])}


def stat_label(stat_id):
    key = str(stat_id)
    named = SCORING_STAT_NAMES.get(key) or STAT_NAMES.get(key)
    if named:
        return named
    try:
        mapped = PLAYER_STATS_MAP.get(int(key))
    except (TypeError, ValueError):
        mapped = None
    return mapped if isinstance(mapped, str) and mapped else f"Stat {key}"


def score_lines(stat):
    """Fantasy points ESPN applied to each stat. A missing ledger stays absent."""
    applied = stat.get("appliedStats") if isinstance(stat, dict) else None
    if not isinstance(applied, dict):
        return None
    counts = stat.get("stats") if isinstance(stat.get("stats"), dict) else {}
    ranked = []
    for key, value in applied.items():
        points = number(value)
        if points is None or points == 0:
            continue
        line = {"label": stat_label(key), "points": points}
        count = number(counts.get(str(key)))
        if count is None:
            count = number(counts.get(key))
        if count is not None:
            line["count"] = count
        ranked.append((str(key), line))
    ranked.sort(key=lambda item: (_LINE_ORDER.get(item[0], len(_LINE_ORDER)), item[1]["label"]))
    return [line for _, line in ranked]


def weekly_stats(raw, through_week):
    """Counting stats already captured for each played week. A missing week stays absent."""
    rows = []
    for period in range(1, through_week + 1):
        actual = source_stat(raw, period, 0)
        stats = breakdown(actual)
        points = number(actual.get("appliedTotal"))
        lines = score_lines(actual)
        if points is None and not stats and not lines:
            continue
        row = {"week": period, "stats": stats}
        if points is not None:
            row["points"] = points
        if lines is not None:
            row["scoreLines"] = lines
        rows.append(row)
    return rows


def kickoff_iso(box_player):
    """UTC kickoff from the box score. A bye or a missing schedule stays absent."""
    game_date = getattr(box_player, "game_date", None) if box_player is not None else None
    if not isinstance(game_date, datetime):
        return None
    try:
        instant = game_date.timestamp()
    except (OSError, OverflowError, ValueError):
        return None
    if not math.isfinite(instant):
        return None
    return datetime.fromtimestamp(instant, timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def normalize_player(player, team_id, week, raw, box_player=None):
    actual = source_stat(raw, week, 0)
    projected = source_stat(raw, week, 1)
    season = source_stat(raw, 0, 0)
    slot = getattr(box_player, "slot_position", None) or player.lineupSlot or "BE"
    player_row = {
        "id": str(player.playerId), "teamId": str(team_id), "name": player.name,
        "position": player.position, "proTeam": player.proTeam, "slot": slot,
        "group": "ir" if slot == "IR" else "bench" if slot == "BE" else "starter",
        "eligibleSlots": list(player.eligibleSlots), "injuryStatus": raw.get("injuryStatus"),
        "weekPoints": number(actual.get("appliedTotal")),
        "projectedPoints": number(projected.get("appliedTotal")),
        "seasonPoints": number(season.get("appliedTotal")),
        "averagePoints": number(season.get("appliedAverage")),
        "weekStats": breakdown(actual), "seasonStats": breakdown(season),
        "weeklyStats": weekly_stats(raw, week),
        "kickoff": kickoff_iso(box_player),
    }
    lines = score_lines(actual)
    if lines is not None:
        player_row["scoreLines"] = lines
    return player_row


FREE_AGENT_LIMIT = 200


def normalize_free_agent(entry, week):
    """One unrostered player for this league. Missing numbers stay null."""
    raw = entry.get("player") if isinstance(entry, dict) else None
    if not isinstance(raw, dict) or raw.get("id") is None or not raw.get("fullName"):
        return None
    try:
        player = Player(entry, SEASON)
    except (KeyError, TypeError, ValueError):
        return None
    actual = source_stat(raw, week, 0)
    projected = source_stat(raw, week, 1)
    season = source_stat(raw, 0, 0)
    owned = number((raw.get("ownership") or {}).get("percentOwned"))
    return {
        "id": str(raw["id"]), "name": raw["fullName"], "position": player.position,
        "proTeam": player.proTeam, "eligibleSlots": list(player.eligibleSlots),
        "status": "waivers" if entry.get("status") == "WAIVERS" else "free",
        "injuryStatus": raw.get("injuryStatus"),
        "weekPoints": number(actual.get("appliedTotal")),
        "projectedPoints": number(projected.get("appliedTotal")),
        "seasonPoints": number(season.get("appliedTotal")),
        "averagePoints": number(season.get("appliedAverage")),
        "percentOwned": round(owned, 1) if owned is not None else None,
    }


def fetch_free_agents(boundary, week):
    """The best unrostered players by season points. One league read with no cookies."""
    filters = {"players": {
        "filterStatus": {"value": ["FREEAGENT", "WAIVERS"]},
        "limit": FREE_AGENT_LIMIT,
        "sortAppliedStatTotal": {"sortAsc": False, "sortPriority": 1, "value": f"00{SEASON}"},
    }}
    data = boundary.league_get(params={"view": "kona_player_info", "scoringPeriodId": week},
                               headers={"x-fantasy-filter": json.dumps(filters)})
    entries = data.get("players") if isinstance(data, dict) else None
    if not isinstance(entries, list):
        raise ValueError("Unexpected ESPN free agent response")
    rows, seen = [], set()
    for entry in entries:
        row = normalize_free_agent(entry, week)
        if row and row["id"] not in seen:
            seen.add(row["id"])
            rows.append(row)
    return rows


def validate_snapshot(summary, roster):
    if not summary["teams"] or len({t["id"] for t in summary["teams"]}) != len(summary["teams"]):
        raise ValueError("Missing or duplicate teams")
    ids = {t["id"] for t in summary["teams"]}
    if any(p["teamId"] not in ids or not p["name"] for p in roster["players"]):
        raise ValueError("Invalid roster ownership")
    keys = [(p["teamId"], p["id"]) for p in roster["players"]]
    if len(set(keys)) != len(keys) or not keys:
        raise ValueError("Empty or duplicate roster")
    if any(side is not None and side not in ids for m in summary["matchups"]
           for side in (m["homeTeamId"], m["awayTeamId"])):
        raise ValueError("Unknown matchup team")
    main, weeks = split_roster(roster)
    for snapshot in (summary, main, *weeks.values()):
        json.dumps(snapshot, allow_nan=False)
        size = firestore_size(snapshot) + 32
        if size > DOCUMENT_LIMIT:
            raise ValueError(f"Snapshot is {size} bytes, over the {DOCUMENT_LIMIT} byte Firestore document limit")
        if size > DOCUMENT_WARNING:
            logging.warning("JFFL %s snapshot is %s bytes, %s%% of the Firestore document limit",
                            summary.get("slug"), size, round(100 * size / DOCUMENT_LIMIT))


# Firestore rejects documents over 1 MiB (1,048,576 bytes) of stored size. Keep room for the name and indexes.
DOCUMENT_LIMIT = 1_000_000
DOCUMENT_WARNING = 850_000


def firestore_size(value):
    """Stored size by Firestore's rules: strings and names count their bytes plus one, numbers and times eight."""
    if isinstance(value, dict):
        return sum(len(str(key).encode()) + 1 + firestore_size(item) for key, item in value.items())
    if isinstance(value, (list, tuple)):
        return sum(firestore_size(item) for item in value)
    if isinstance(value, str):
        return len(value.encode()) + 1
    if value is None or isinstance(value, bool):
        return 1
    return 8


def weekly_matchups(boundary, current_week):
    result = []
    periods = boundary.raw_settings.get('scheduleSettings', {}).get('matchupPeriods', {})
    for matchup in boundary.raw_schedule.values():
        period = matchup.get('matchupPeriodId')
        weeks = periods.get(str(period), [period])
        for week in weeks:
            if not isinstance(week, int):
                continue
            if week > current_week and not any('teamId' in matchup.get(side, {}) for side in ('home', 'away')):
                continue
            row = {'id': f"{week}-{matchup['id']}", 'week': week,
                   'status': 'final' if matchup.get('winner') in ('HOME', 'AWAY', 'TIE') else 'live' if week == current_week else 'pending'}
            for side in ('home', 'away'):
                raw = matchup.get(side, {})
                row[f'{side}TeamId'] = str(raw['teamId']) if 'teamId' in raw else None
                row[f'{side}Score'] = number(raw.get('pointsByScoringPeriod', {}).get(str(week)))
                if row[f'{side}Score'] is None and len(weeks) == 1:
                    row[f'{side}Score'] = number(raw.get('totalPointsLive', raw.get('totalPoints'))) if week == current_week or row['status'] == 'final' else None
                row[f'{side}Projected'] = number(raw.get('totalProjectedPointsLive')) if week == current_week else None
            result.append(row)
    return sorted(result, key=lambda row: (row['week'], row['id']))


BENCH_SLOTS = {"BE", "IR", ""}
LINEUP_ORDER = ["QB", "RB", "WR", "TE", "RB/WR/TE", "FLEX", "D/ST", "K"]
# ESPN player.defaultPositionId. These are not lineup slot ids: slot 3 is RB/WR, but position 3 is WR.
DEFAULT_POSITION_IDS = {
    1: "QB", 2: "RB", 3: "WR", 4: "TE", 5: "K", 7: "P",
    9: "DT", 10: "DE", 11: "LB", 12: "CB", 13: "S", 14: "HC", 15: "TQB", 16: "D/ST",
}


def player_position(raw, slot):
    """The player's own position. A flex slot such as RB/WR is where they were started, not what they are."""
    name = raw.get("fullName") or ""
    for pos in raw.get("eligibleSlots") or []:
        if pos == 25:
            continue
        label = POSITION_MAP.get(pos)
        if not isinstance(label, str) or not label:
            continue
        if "/" not in label or "/" in name:
            return label
    mapped = DEFAULT_POSITION_IDS.get(raw.get("defaultPositionId"))
    if mapped:
        return mapped
    if isinstance(slot, str) and slot not in BENCH_SLOTS and "/" not in slot:
        return slot
    return ""


def matchup_period_map(boundary):
    """Week to ESPN matchup period. Playoff weeks can share one period."""
    periods = boundary.raw_settings.get("scheduleSettings", {}).get("matchupPeriods", {})
    mapping = {}
    if not isinstance(periods, dict):
        return mapping
    for period, weeks in periods.items():
        try:
            period_id = int(period)
        except (TypeError, ValueError):
            continue
        if isinstance(period_id, bool) or not isinstance(weeks, list):
            continue
        for week in weeks:
            if isinstance(week, int) and not isinstance(week, bool):
                mapping[str(week)] = period_id
    return mapping


def matchup_period_for_week(mapping, week):
    if isinstance(mapping, dict):
        period = mapping.get(str(week))
        if isinstance(period, int) and not isinstance(period, bool):
            return period
    return week


def matchup_period_for(league, week):
    periods = getattr(league.settings, "matchup_periods", {}) or {}
    for matchup_id, weeks in periods.items():
        if week in weeks:
            return matchup_id
    return None


def week_lineups(schedule, week):
    """Starters for one scoring period. Missing points stay absent, including a player who did not play."""
    rows = []
    for matchup in schedule:
        for side in ("home", "away"):
            team = matchup.get(side) or {}
            if "teamId" not in team:
                continue
            players = []
            for entry in team.get("rosterForCurrentScoringPeriod", {}).get("entries", []):
                raw = entry.get("playerPoolEntry", {}).get("player") or entry.get("player") or {}
                if "id" not in raw or not raw.get("fullName"):
                    continue
                slot = POSITION_MAP.get(entry.get("lineupSlotId"), "BE")
                if slot in BENCH_SLOTS:
                    continue
                actual = source_stat(raw, week, 0)
                players.append({
                    "id": str(raw["id"]),
                    "name": raw["fullName"],
                    "position": player_position(raw, slot),
                    "proTeam": PRO_TEAM_MAP.get(raw.get("proTeamId"), "None"),
                    "slot": slot,
                    "points": number(actual.get("appliedTotal")),
                })
            players.sort(key=lambda player: (LINEUP_ORDER.index(player["slot"]) if player["slot"] in LINEUP_ORDER else len(LINEUP_ORDER), player["name"]))
            if players:
                rows.append({"week": week, "teamId": str(team["teamId"]), "players": players})
    return rows


SCOREBOARD_URL = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard"
QUARTER_SECONDS = 15 * 60
ABBR_ALIAS = {"WAS": "WSH", "WSH": "WSH", "LA": "LAR", "LAR": "LAR", "JAC": "JAX", "JAX": "JAX"}
KNOWN_ABBR = {abbr for abbr in PRO_TEAM_MAP.values() if abbr != "None"}


def team_abbr(value):
    if not isinstance(value, str):
        return None
    abbr = ABBR_ALIAS.get(value.strip().upper(), value.strip().upper())
    return abbr if abbr in KNOWN_ABBR else None


def _clock_seconds(value):
    if isinstance(value, (int, float)) and not isinstance(value, bool) and value >= 0:
        return float(value)
    if not isinstance(value, str) or ":" not in value:
        return None
    minutes, _, seconds = value.partition(":")
    try:
        return int(minutes) * 60 + float(seconds)
    except ValueError:
        return None


def game_progress(status):
    """Share of a regulation game already played. Overtime stays under 1 until the final."""
    if not isinstance(status, dict):
        return 0
    kind = status.get("type") if isinstance(status.get("type"), dict) else {}
    state = kind.get("state")
    if state == "post" or kind.get("completed") is True:
        return 1
    if state != "in":
        return 0
    period = status.get("period")
    if isinstance(period, bool) or not isinstance(period, int) or period < 1:
        return 0
    name = kind.get("name") or ""
    short = kind.get("shortDetail") if isinstance(kind.get("shortDetail"), str) else ""
    if name == "STATUS_HALFTIME" or short.lower() == "halftime":
        return 0.5
    if period >= 5:
        return 0.99
    remaining = _clock_seconds(status.get("clock"))
    if remaining is None:
        remaining = _clock_seconds(status.get("displayClock"))
    if remaining is None:
        remaining = QUARTER_SECONDS
    remaining = min(QUARTER_SECONDS, remaining)
    fraction = ((period - 1) + (1 - remaining / QUARTER_SECONDS)) / 4
    return round(min(0.99, max(0, fraction)), 4)


def game_detail(status):
    if not isinstance(status, dict):
        return ""
    kind = status.get("type") if isinstance(status.get("type"), dict) else {}
    state = kind.get("state")
    period = status.get("period") if isinstance(status.get("period"), int) and not isinstance(status.get("period"), bool) else 0
    clock = status.get("displayClock") if isinstance(status.get("displayClock"), str) else ""
    name = kind.get("name") or ""
    if state == "post":
        return "Final/OT" if period > 4 else "Final"
    if name == "STATUS_HALFTIME":
        return "Halftime"
    if state == "in" and period >= 5:
        return f"OT {clock}".strip()
    if state == "in" and period >= 1:
        return f"Q{period} {clock}".strip()
    short = kind.get("shortDetail")
    return short if isinstance(short, str) else ""


def _kickoff(value):
    if not isinstance(value, str) or "T" not in value or len(value) > 40:
        return None
    return value if value.endswith("Z") else None


def parse_nfl_scoreboard(payload):
    """NFL games keyed by the abbreviation used on fantasy rosters. A bad payload is empty."""
    if not isinstance(payload, dict):
        return {}
    events = payload.get("events")
    if not isinstance(events, list):
        return {}
    games = {}
    for event in events:
        if not isinstance(event, dict):
            continue
        competitions = event.get("competitions")
        competition = competitions[0] if isinstance(competitions, list) and competitions else {}
        if not isinstance(competition, dict):
            continue
        status = competition.get("status") if isinstance(competition.get("status"), dict) else {}
        kind = status.get("type") if isinstance(status.get("type"), dict) else {}
        state = kind.get("state")
        if state not in ("pre", "in", "post"):
            continue
        competitors = competition.get("competitors")
        if not isinstance(competitors, list):
            continue
        sides = []
        team_ids = {}
        home_id = away_id = None
        for competitor in competitors:
            if not isinstance(competitor, dict):
                continue
            team = competitor.get("team") if isinstance(competitor.get("team"), dict) else {}
            abbr = team_abbr(team.get("abbreviation"))
            if abbr:
                sides.append(abbr)
                if team.get("id") is not None:
                    team_ids[str(team["id"])] = abbr
                    if competitor.get("homeAway") == "home":
                        home_id = str(team["id"])
                    elif competitor.get("homeAway") == "away":
                        away_id = str(team["id"])
        if len(sides) != 2 or sides[0] == sides[1]:
            continue
        kickoff = _kickoff(competition.get("date")) or _kickoff(event.get("date"))
        progress = game_progress(status)
        detail = game_detail(status)
        for index, abbr in enumerate(sides):
            games[abbr] = {
                "kickoff": kickoff,
                "state": state,
                "detail": detail,
                "progress": progress,
                "opponent": sides[1 - index],
            }
            # Used to read play-by-play. Not published.
            if event.get("id") is not None and len(team_ids) == 2:
                games[abbr].update(eventId=str(event["id"]), teamIds=dict(team_ids), homeId=home_id, awayId=away_id)
    return games


def fetch_nfl_games(week):
    """One public NFL scoreboard read. No cookies and no league identity."""
    if isinstance(week, bool) or not isinstance(week, int) or week < 1 or week > 18:
        return {}
    response = requests.get(SCOREBOARD_URL, params={"seasontype": 2, "week": week}, timeout=(3, 10))
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict):
        raise ValueError("Unexpected ESPN scoreboard response")
    return parse_nfl_scoreboard(payload)


def fetch_league(slug):
    config = LEAGUES[slug]
    league = League(league_id=config["id"], year=SEASON, fetch_league=False)
    boundary = BoundedRequests(config["id"], SEASON)
    league.espn_request = boundary
    try:
        league.fetch_league()
        week = league.current_week
        lineups = []
        for past in range(1, week):
            period = matchup_period_for(league, past)
            if period is None:
                continue
            try:
                schedule = boundary.scoring_period_schedule(past, period)
            except TimeoutError:
                break
            lineups.extend(week_lineups(schedule, past))
        boxes = league.box_scores(week)
        lineups.extend(week_lineups(boundary.raw_matchups, week))
        ranks = {team.team_id: index + 1 for index, team in enumerate(league.standings())}
        completed = min((team.wins + team.losses + team.ties for team in league.teams), default=0)
        # This operates on already-fetched schedules and adds no ESPN requests.
        previous_ranks = {team.team_id: index + 1 for index, team in enumerate(league.standings_weekly(completed - 1))} if completed > 1 else {}
        season_ranks = {team.team_id: index + 1 for index, team in enumerate(league.standings_weekly(14))} if completed >= 14 else ranks
        box_players = {}
        matchups = []
        for index, box in enumerate(boxes):
            home_id = str(box.home_team.team_id) if box.home_team else None
            away_id = str(box.away_team.team_id) if box.away_team else None
            raw_box = next((item for item in boundary.raw_matchups
                            if item.get('matchupPeriodId') == league.currentMatchupPeriod
                            and str(item.get("home", {}).get("teamId")) == str(home_id)
                            and str(item.get("away", {}).get("teamId")) == str(away_id)), {})
            home_raw, away_raw = raw_box.get("home", {}), raw_box.get("away", {})
            for team_id, lineup in ((home_id, box.home_lineup), (away_id, box.away_lineup)):
                for player in lineup:
                    box_players[(team_id, str(player.playerId))] = player
            matchups.append({"id": f"{week}-{index}", "homeTeamId": home_id, "awayTeamId": away_id,
                             "homeScore": number(home_raw.get("totalPointsLive", home_raw.get("totalPoints"))),
                             "awayScore": number(away_raw.get("totalPointsLive", away_raw.get("totalPoints"))),
                             "homeProjected": number(home_raw.get("totalProjectedPointsLive")),
                             "awayProjected": number(away_raw.get("totalProjectedPointsLive"))})
        teams, players = [], []
        for team in league.teams:
            teams.append({"id": str(team.team_id), "name": team.team_name,
                          "logoUrl": espn_image_url(getattr(team, "logo_url", None)),
                          "abbreviation": team.team_abbrev, "rank": ranks.get(team.team_id),
                          "wins": number(team.wins), "losses": number(team.losses), "ties": number(team.ties),
                          "pointsFor": number(team.points_for), "pointsAgainst": number(team.points_against),
                          "rosterCount": len(team.roster), 'previousRank': previous_ranks.get(team.team_id),
                          'draftRank': number(boundary.raw_teams.get(str(team.team_id), {}).get('draftDayProjectedRank')),
                          'regularSeasonRank': season_ranks.get(team.team_id),
                          'finalStanding': number(team.final_standing) if team.final_standing else None})
            for player in team.roster:
                players.append(normalize_player(player, team.team_id, week,
                               boundary.raw_players.get(str(player.playerId), {}),
                               box_players.get((str(team.team_id), str(player.playerId)))))
        stamp = now_iso()
        common = {"schemaVersion": 1, "leagueId": str(config["id"]), "slug": slug,
                  "leagueName": config["name"], "season": SEASON, "week": week,
                  "updatedAt": stamp, "lastAttemptAt": stamp, "refreshStatus": "ok"}
        scoring = []
        for item in boundary.raw_settings.get("scoringSettings", {}).get("scoringItems", []):
            value = number(item.get("points"))
            if value is not None and value != 0:
                stat_id = str(item["statId"])
                label = SCORING_STAT_NAMES.get(stat_id) or STAT_NAMES.get(stat_id) or PLAYER_STATS_MAP.get(int(stat_id), f"ESPN stat {stat_id}")
                scoring.append({"name": label, "points": value})
        summary = {**common, "teams": sorted(teams, key=lambda t: t["rank"]), "matchups": matchups, "scoring": scoring,
                   'weeklyMatchups': weekly_matchups(boundary, week), 'completedWeeks': completed}
        roster = {**common, "players": players, "weeklyLineups": lineups}
        try:
            rostered = {player["id"] for player in players}
            available = [row for row in fetch_free_agents(boundary, week) if row["id"] not in rostered]
            roster["freeAgents"] = available
            roster["freeAgentsAt"] = stamp
        except Exception as error:
            # The league snapshot still publishes; the last good list is kept by the sync.
            logging.error("JFFL free agents unavailable for %s (%s)", slug, type(error).__name__)
        validate_snapshot(summary, roster)
        summary["_matchupPeriods"] = matchup_period_map(boundary)
        return summary, roster
    finally:
        boundary.session.close()


def live_view(schedule, week):
    """Current-week scores and player points from one matchup response."""
    matchups, players = [], []
    for matchup in schedule or []:
        if not isinstance(matchup, dict):
            continue
        home = matchup.get("home") if isinstance(matchup.get("home"), dict) else {}
        away = matchup.get("away") if isinstance(matchup.get("away"), dict) else {}
        matchups.append({
            "homeTeamId": str(home["teamId"]) if "teamId" in home else None,
            "awayTeamId": str(away["teamId"]) if "teamId" in away else None,
            "homeScore": number(home.get("totalPointsLive", home.get("totalPoints"))),
            "awayScore": number(away.get("totalPointsLive", away.get("totalPoints"))),
            "homeProjected": number(home.get("totalProjectedPointsLive")),
            "awayProjected": number(away.get("totalProjectedPointsLive")),
        })
        for side in (home, away):
            if "teamId" not in side:
                continue
            team_id = str(side["teamId"])
            entries = side.get("rosterForCurrentScoringPeriod", {}).get("entries", [])
            if not isinstance(entries, list):
                continue
            for entry in entries:
                if not isinstance(entry, dict):
                    continue
                raw = entry.get("playerPoolEntry", {}).get("player") or entry.get("player") or {}
                if not isinstance(raw, dict) or "id" not in raw:
                    continue
                actual = source_stat(raw, week, 0)
                points = number(actual.get("appliedTotal"))
                player = {"teamId": team_id, "id": str(raw["id"])}
                if points is not None:
                    player["weekPoints"] = points
                    stats = breakdown(actual)
                    if stats:
                        player["weekStats"] = stats
                lines = score_lines(actual)
                if lines is not None:
                    player["scoreLines"] = lines
                players.append(player)
    return {"week": week, "matchups": matchups, "players": players}


def fetch_live_scores(slug, week, matchup_period):
    """One current-week request. Past weeks stay on the last full sync."""
    if slug not in LEAGUES or isinstance(week, bool) or not isinstance(week, int):
        raise ValueError("Live scores need a known league and week")
    boundary = BoundedRequests(LEAGUES[slug]["id"], SEASON)
    try:
        schedule = boundary.scoring_period_schedule(week, matchup_period)
        return live_view(schedule, week)
    finally:
        boundary.session.close()
