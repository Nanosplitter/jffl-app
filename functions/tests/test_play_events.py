from datetime import datetime, timezone

from espn_adapter import parse_nfl_scoreboard
from live_timeline import fold_live
from play_events import collect_events, game_plays, roster_events

ATHLETE = "http://sports.core.api.espn.com/v2/sports/football/leagues/nfl/seasons/2026/athletes/{}"
TEAM = "http://sports.core.api.espn.com/v2/sports/football/leagues/nfl/seasons/2026/teams/{}"
TEAMS = {"12": "KC", "14": "LAR"}


def _play(play_id, kind, when, team, parts, yards=0, scoring=False, short="", home=0, away=0):
    return {
        "id": play_id, "sequenceNumber": play_id, "type": {"text": kind}, "text": short, "shortText": short,
        "wallclock": when, "team": {"$ref": TEAM.format(team)}, "statYardage": yards, "scoringPlay": scoring,
        "homeScore": home, "awayScore": away,
        "participants": [{"type": role, "athlete": {"$ref": ATHLETE.format(athlete)}} for role, athlete in parts],
    }


PLAYS = [
    _play("1", "Rush", "2026-12-04T01:20:00Z", "12", [("rusher", "100")], yards=4, short="Isiah Pacheco 4 Yd Rush"),
    _play("2", "Pass Reception", "2026-12-04T01:25:00Z", "12", [("passer", "200"), ("receiver", "300")], yards=38, short="Patrick Mahomes Pass Complete for 38 Yds to Rashee Rice"),
    _play("3", "Passing Touchdown", "2026-12-04T01:30:00Z", "12", [("passer", "200"), ("receiver", "300"), ("scorer", "300")], yards=12, scoring=True, short="Rashee Rice 12 Yd pass from Patrick Mahomes", away=7),
    _play("4", "Pass Interception Return", "2026-12-04T01:40:00Z", "14", [("passer", "200"), ("returner", "900")], yards=0, short="Kamren Kinchens Interception Return", away=7),
]


def test_game_plays_keeps_big_gains_scores_and_turnovers_with_their_points():
    rows = game_plays(PLAYS, TEAMS, kickoff="2026-12-04T01:15:00Z", home_id="14", away_id="12")
    assert [row["play"] for row in rows] == ["2", "3", "4"]
    gain, touchdown, pick = rows
    assert gain["kind"] == "gain" and gain["athletes"] == {"200": 1, "300": 3}
    assert touchdown["kind"] == "td" and touchdown["athletes"]["300"] == 8 and touchdown["athletes"]["200"] == 5
    assert touchdown["text"] == "Rashee Rice 12 Yd pass from Patrick Mahomes"
    assert pick["kind"] == "turnover" and pick["athletes"] == {"200": -2}
    assert pick["defenses"]["LAR"] > 0


def test_roster_events_match_starters_by_id_and_defenses_by_team():
    rows = game_plays(PLAYS, TEAMS, kickoff="2026-12-04T01:15:00Z", home_id="14", away_id="12")
    roster = {"players": [
        {"id": "200", "teamId": "4", "name": "Patrick Mahomes", "position": "QB", "proTeam": "KC", "group": "starter", "slot": "QB"},
        {"id": "300", "teamId": "5", "name": "Rashee Rice", "position": "WR", "proTeam": "KC", "group": "bench", "slot": "BE"},
        {"id": "-16014", "teamId": "5", "name": "Rams D/ST", "position": "D/ST", "proTeam": "LAR", "group": "starter", "slot": "D/ST"},
    ]}
    events = roster_events("401", rows, roster)
    assert [(event["play"], event["playerId"]) for event in events] == [("2", "200"), ("3", "200"), ("4", "200"), ("4", "-16014")]
    assert events[2]["points"] == -2 and events[2]["kind"] == "turnover"
    assert events[3]["points"] > 0 and events[3]["teamId"] == "5" and events[3]["game"] == "401"


def _games(state):
    return {"KC": {"state": state, "kickoff": "2026-12-04T01:15:00Z", "eventId": "401", "teamIds": TEAMS, "homeId": "14", "awayId": "12"}}


ROSTER = {"players": [{"id": "200", "teamId": "4", "name": "Patrick Mahomes", "position": "QB", "proTeam": "KC", "group": "starter", "slot": "QB"}]}


def test_collect_reads_a_live_game_each_time_and_a_finished_game_once():
    calls = []

    def plays_for(event_id):
        calls.append(event_id)
        return PLAYS

    events, final = collect_events(None, _games("in"), ROSTER, plays_for, {})
    assert len(events) == 3 and final == []
    previous = {"events": events, "playsFinal": final}
    events, final = collect_events(previous, _games("post"), ROSTER, plays_for, {})
    assert final == ["401"] and len(events) == 3
    assert collect_events({"events": events, "playsFinal": final}, _games("post"), ROSTER, plays_for, {}) is None
    assert calls == ["401", "401"]


def test_collect_keeps_saved_plays_when_a_read_fails():
    saved = {"events": [{"game": "401", "play": "2", "t": 1}], "playsFinal": []}

    def broken(event_id):
        raise TimeoutError("down")

    assert collect_events(saved, _games("in"), ROSTER, broken, {}) is None
    assert collect_events(saved, None, ROSTER, broken, {}) is None


def test_collect_reads_live_games_at_the_same_time():
    import threading
    import time

    games = {f"T{n}": {**_games("in")["KC"], "eventId": f"40{n}"} for n in range(6)}
    running = []
    peak = []
    lock = threading.Lock()

    def plays_for(event_id):
        with lock:
            running.append(event_id)
            peak.append(len(running))
        time.sleep(0.05)
        with lock:
            running.remove(event_id)
        if event_id == "403":
            raise TimeoutError("down")
        return PLAYS

    cache = {}
    events, final = collect_events(None, games, ROSTER, plays_for, cache)
    assert max(peak) > 1
    assert cache["403"] is None and all(cache[f"40{n}"] for n in (0, 1, 2, 4, 5))
    assert {row["game"] for row in events} == {"400", "401", "402", "404", "405"} and final == []

def _summary(score):
    return {"slug": "premier", "season": 2026, "week": 13,
            "matchups": [{"homeTeamId": "4", "awayTeamId": "5", "homeScore": score, "awayScore": 0.0, "homeProjected": 100.0, "awayProjected": 90.0}]}


def test_fold_live_stores_plays_and_resets_them_on_a_new_week():
    now = datetime(2026, 12, 6, 18, tzinfo=timezone.utc)
    event = {"game": "401", "play": "2", "t": 1}
    first = fold_live(None, _summary(6.0), {}, now, plays=([event], ["401"]))
    assert first["events"] == [event] and first["playsFinal"] == ["401"]
    assert fold_live(first, _summary(6.0), {}, now) is None
    assert fold_live(first, _summary(6.0), {}, now, plays=([event], ["401"])) is None
    next_week = fold_live(first, {**_summary(0.0), "week": 14}, {}, now)
    assert "events" not in next_week and "playsFinal" not in next_week


def test_scoreboard_keeps_event_ids_for_play_by_play():
    payload = {"events": [{"id": "401", "competitions": [{"date": "2026-12-04T01:15Z", "status": {"type": {"state": "in"}}, "competitors": [
        {"homeAway": "home", "team": {"id": "14", "abbreviation": "LAR"}},
        {"homeAway": "away", "team": {"id": "12", "abbreviation": "KC"}},
    ]}]}]}
    games = parse_nfl_scoreboard(payload)
    assert games["KC"]["eventId"] == "401"
    assert games["KC"]["teamIds"] == {"14": "LAR", "12": "KC"}
    assert games["KC"]["homeId"] == "14" and games["KC"]["awayId"] == "12"


def test_events_carry_the_role_and_yards_for_a_short_label():
    rows = game_plays(PLAYS, TEAMS, kickoff="2026-12-04T01:15:00Z", home_id="14", away_id="12")
    roster = {"players": [
        {"id": "300", "teamId": "5", "name": "Rashee Rice", "position": "WR", "proTeam": "KC", "group": "starter", "slot": "WR"},
        {"id": "-16014", "teamId": "6", "name": "Rams D/ST", "position": "D/ST", "proTeam": "LAR", "group": "starter", "slot": "D/ST"},
    ]}
    events = roster_events("401", rows, roster)
    assert [(event["play"], event["role"], event["yards"]) for event in events] == [("2", "receiver", 38), ("3", "receiver", 12), ("4", "defense", 0)]
