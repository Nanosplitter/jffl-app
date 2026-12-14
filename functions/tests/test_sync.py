import json
import copy
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from espn_adapter import SCORING_STAT_NAMES, BoundedRequests, espn_image_url, kickoff_iso, live_view, normalize_player, validate_snapshot, week_lineups, weekly_matchups
from history_archive import fold_public_history
from sync_service import retain_lineup_locks, retain_projections, sync_leagues


class MemoryStore:
    def __init__(self):
        self.snapshots = {}
        self.history = {}

    def latest(self, slug):
        snapshot = self.snapshots.get(slug)
        return copy.deepcopy(snapshot[0]) if snapshot else None

    def latest_roster(self, slug):
        snapshot = self.snapshots.get(slug)
        return copy.deepcopy(snapshot[1]) if snapshot else None

    def publish(self, slug, summary, roster):
        self.snapshots[slug] = (copy.deepcopy(summary), copy.deepcopy(roster))

    def fold_history(self, summary):
        season = summary.get("season")
        folded = fold_public_history(self.history.get(season), summary)
        if folded:
            self.history[season] = folded

    def mark_failed(self, slug, stamp):
        if slug in self.snapshots:
            for snapshot in self.snapshots[slug]:
                snapshot.update(refreshStatus="error", lastAttemptAt=stamp)


def test_custom_team_logos_are_kept_when_they_are_https_images():
    espn = "https://g.espncdn.com/lm-static/ffl/images/default_logos/20.svg"
    custom = "https://images.rapgenius.com/example.960x960x1.jpg"
    assert espn_image_url(espn) == espn
    assert espn_image_url(custom) == custom
    assert espn_image_url("http://images.rapgenius.com/example.jpg") is None
    assert espn_image_url("https://example.com/not-an-image") is None
    assert espn_image_url("https://user:pass@images.rapgenius.com/example.jpg") is None
    assert espn_image_url("") is None


def test_provider_failure_preserves_snapshot_and_continues_other_leagues():
    store = MemoryStore()
    old = {"updatedAt": "old-success", "refreshStatus": "ok", "teams": [{"id": "1"}]}
    store.publish("championship", old, {"updatedAt": "old-success", "players": [{"id": "42"}]})

    def fetch(slug):
        if slug == "championship":
            raise TimeoutError("provider failure")
        return {"updatedAt": "new-success", "teams": [{"id": "2"}]}, {"players": [{"id": "1"}]}

    assert sync_leagues(store, fetch) == {"premier": "ok", "championship": "error", "league-one": "ok"}
    assert store.snapshots["championship"][0]["updatedAt"] == "old-success"
    assert store.snapshots["championship"][1]["players"] == [{"id": "42"}]
    assert store.snapshots["championship"][0]["refreshStatus"] == "error"
    assert store.snapshots["league-one"][0]["updatedAt"] == "new-success"


def test_live_timeline_does_not_block_a_publish():
    class LiveStore(MemoryStore):
        def __init__(self):
            super().__init__()
            self.live = {}
            self.fail_live = False

        def latest_live(self, slug):
            return copy.deepcopy(self.live.get(slug))

        def publish_live(self, slug, document):
            if self.fail_live:
                raise ConnectionError("live write failed")
            self.live[slug] = copy.deepcopy(document)

    store = LiveStore()
    calls = []

    def fetch(slug):
        return {
            "slug": slug, "season": 2026, "week": 6, "updatedAt": "new",
            "teams": [{"id": "1"}], "matchups": [{
                "homeTeamId": "1", "awayTeamId": "2",
                "homeScore": 10, "awayScore": None, "homeProjected": 80, "awayProjected": None,
            }],
        }, {"players": [{"id": "9"}]}

    def games_for(week):
        calls.append(week)
        raise TimeoutError("scoreboard down")

    assert sync_leagues(store, fetch, games_for) == {"premier": "ok", "championship": "ok", "league-one": "ok"}
    assert calls == [6]
    assert store.snapshots["premier"][0]["updatedAt"] == "new"
    assert store.live["premier"]["series"]["1"]["s"] == [10]
    assert store.live["premier"]["series"]["2"]["s"] == [None]
    assert store.live["premier"]["games"] == {}

    def fetch_again(slug):
        summary, roster = fetch(slug)
        summary["matchups"][0]["homeScore"] = 11
        summary["updatedAt"] = "newer"
        return summary, roster

    store.fail_live = True
    assert sync_leagues(store, fetch_again, lambda week: {})["championship"] == "ok"
    assert store.snapshots["premier"][0]["updatedAt"] == "newer"
    assert store.live["premier"]["series"]["1"]["s"] == [10]


def test_each_live_week_is_kept_when_the_next_week_publishes():
    class WeekStore(MemoryStore):
        def __init__(self):
            super().__init__()
            self.live = {}
            self.weeks = {}

        def latest_live(self, slug):
            return copy.deepcopy(self.live.get(slug))

        def publish_live(self, slug, document):
            self.live[slug] = copy.deepcopy(document)

        def publish_live_week(self, season, slug, week, document):
            self.weeks[f"{season}-{slug}-{week}"] = copy.deepcopy(document)

    store = WeekStore()

    def fetch(week, score):
        def load(slug):
            return {
                "slug": slug, "season": 2026, "week": week, "updatedAt": "t",
                "teams": [{"id": "1"}],
                "matchups": [{
                    "homeTeamId": "1", "awayTeamId": "2",
                    "homeScore": score, "awayScore": 3, "homeProjected": 80, "awayProjected": 70,
                }],
            }, {"players": []}
        return load

    assert sync_leagues(store, fetch(6, 10), lambda week: {})["premier"] == "ok"
    assert store.weeks["2026-premier-6"]["series"]["1"]["s"] == [10]
    assert sync_leagues(store, fetch(6, 10), lambda week: {})["premier"] == "ok"
    assert store.weeks["2026-premier-6"]["week"] == 6
    assert sync_leagues(store, fetch(7, 1), lambda week: {})["premier"] == "ok"
    assert store.weeks["2026-premier-6"]["series"]["1"]["s"] == [10]
    assert store.weeks["2026-premier-6"]["week"] == 6
    assert store.weeks["2026-premier-7"]["series"]["1"]["s"] == [1]
    assert store.live["premier"]["week"] == 7


def test_failure_to_record_error_does_not_stop_other_leagues():
    class FailingMetadataStore(MemoryStore):
        def mark_failed(self, slug, stamp):
            raise ConnectionError("temporary database failure")

    store = FailingMetadataStore()

    def fetch(slug):
        if slug == "premier":
            raise TimeoutError()
        return {"teams": [{"id": "1"}]}, {"players": [{"id": "2"}]}

    assert sync_leagues(store, fetch) == {"premier": "error", "championship": "ok", "league-one": "ok"}
    assert "league-one" in store.snapshots


@pytest.mark.parametrize("slot,group", [("BE", "bench"), ("IR", "ir"), ("D/ST", "starter"), ("RB/WR/TE", "starter")])
def test_lineup_and_missing_values(slot, group):
    player = SimpleNamespace(playerId=-16016, name="Vikings D/ST", position="D/ST", proTeam="MIN",
                             eligibleSlots=["D/ST", "BE", "IR"], lineupSlot=slot)
    result = normalize_player(player, 29, 3, {})
    assert result["id"] == "-16016"
    assert result["group"] == group
    assert result["projectedPoints"] is None
    assert result["seasonPoints"] is None
    assert result["weekPoints"] is None
    assert result["kickoff"] is None


def test_kickoff_is_the_utc_instant_from_the_box_score_clock():
    instant = datetime(2026, 10, 18, 20, 25, tzinfo=timezone.utc)
    box = SimpleNamespace(game_date=datetime.fromtimestamp(instant.timestamp()))
    assert kickoff_iso(box) == "2026-10-18T20:25:00Z"
    assert kickoff_iso(SimpleNamespace()) is None
    assert kickoff_iso(None) is None


def test_scoring_rules_name_the_yardage_bundles_and_field_goal_ranges():
    assert SCORING_STAT_NAMES["8"] == "Every 25 pass yards"
    assert SCORING_STAT_NAMES["28"] == "Every 10 rush yards"
    assert SCORING_STAT_NAMES["48"] == "Every 10 rec yards"
    assert SCORING_STAT_NAMES["198"] == "Field goals 50-59"
    assert SCORING_STAT_NAMES["209"] == "1-pt safety"


def test_week_lineups_keep_starters_and_leave_missing_points_blank():
    played = {"seasonId": 2026, "scoringPeriodId": 2, "statSourceId": 0, "statSplitTypeId": 0, "appliedTotal": 21.5}
    silent = {"seasonId": 2026, "scoringPeriodId": 2, "statSourceId": 0, "statSplitTypeId": 0, "appliedTotal": 0}
    schedule = [{"home": {"teamId": 7, "rosterForCurrentScoringPeriod": {"entries": [
        {"lineupSlotId": 0, "playerPoolEntry": {"player": {"id": 1, "fullName": "Quarterback", "defaultPositionId": 0, "proTeamId": 2, "stats": [played]}}},
        {"lineupSlotId": 16, "playerPoolEntry": {"player": {"id": -16016, "fullName": "Vikings D/ST", "defaultPositionId": 16, "proTeamId": 16, "stats": []}}},
        {"lineupSlotId": 20, "playerPoolEntry": {"player": {"id": 9, "fullName": "Benched", "defaultPositionId": 2, "proTeamId": 2, "stats": [played]}}},
        {"lineupSlotId": 17, "playerPoolEntry": {"player": {"id": 3, "fullName": "Kicker", "defaultPositionId": 17, "proTeamId": 1, "stats": [silent]}}},
    ]}}, "away": {}}]
    rows = week_lineups(schedule, 2)
    assert len(rows) == 1
    assert rows[0]["teamId"] == "7"
    assert [player["name"] for player in rows[0]["players"]] == ["Quarterback", "Vikings D/ST", "Kicker"]
    assert rows[0]["players"][1]["id"] == "-16016"
    assert rows[0]["players"][1]["points"] is None
    assert rows[0]["players"][2]["points"] == 0
    assert [player["position"] for player in rows[0]["players"]] == ["QB", "D/ST", "K"]


def test_week_lineups_use_the_player_position_not_the_flex_slot():
    """defaultPositionId is not a lineup slot. Slot 3 is RB/WR, but position 3 is WR."""
    def entry(slot, player_id, name, position_id, slots, team):
        return {"lineupSlotId": slot, "playerPoolEntry": {"player": {
            "id": player_id, "fullName": name, "defaultPositionId": position_id,
            "eligibleSlots": slots, "proTeamId": team, "stats": [],
        }}}

    schedule = [{"home": {"teamId": 7, "rosterForCurrentScoringPeriod": {"entries": [
        entry(0, 1, "Drake Maye", 1, [0, 20, 21], 17),
        entry(3, 4701936, "Matthew Golden", 3, [3, 4, 23, 7, 20, 21], 9),
        entry(5, 4242557, "Isaiah Likely", 4, [5, 6, 23, 7, 20, 21], 19),
        entry(17, 4429013, "Will Reichard", 5, [17, 20, 21], 16),
        entry(16, -16016, "Vikings D/ST", 16, [16, 20, 21], 16),
        entry(4, 9, "Slots Missing", 3, None, 9),
    ]}}, "away": {}}]
    rows = week_lineups(schedule, 9)
    found = {player["name"]: (player["position"], player["slot"]) for player in rows[0]["players"]}
    assert found["Drake Maye"] == ("QB", "QB")
    assert found["Matthew Golden"] == ("WR", "RB/WR")
    assert found["Isaiah Likely"] == ("TE", "WR/TE")
    assert found["Will Reichard"] == ("K", "K")
    assert found["Vikings D/ST"] == ("D/ST", "D/ST")
    assert found["Slots Missing"] == ("WR", "WR")


def test_past_week_fetch_does_not_replace_the_season_schedule():
    boundary = BoundedRequests(1, 2026)
    boundary.raw_schedule = {"9": {"id": 9, "home": {"pointsByScoringPeriod": {"1": 10}}}}
    boundary.raw_matchups = [{"id": 9}]

    def fake_get(params=None, headers=None, extend=""):
        boundary._capture({"schedule": [{"id": 2, "home": {"teamId": 1, "rosterForCurrentScoringPeriod": {"entries": []}}}]})
        return {"schedule": [{"id": 2, "home": {"teamId": 1}}]}

    boundary.league_get = fake_get
    schedule = boundary.scoring_period_schedule(2, 2)
    assert schedule[0]["id"] == 2
    assert boundary.raw_schedule["9"]["home"]["pointsByScoringPeriod"]["1"] == 10
    assert boundary.raw_matchups == [{"id": 9}]
    boundary.session.close()


def test_weekly_stats_keep_played_weeks_and_skip_missing_ones():
    player = SimpleNamespace(playerId=1, name="Player", position="QB", proTeam="BUF",
                             eligibleSlots=["QB"], lineupSlot="QB")
    raw = {"stats": [
        {"seasonId": 2026, "scoringPeriodId": 1, "statSourceId": 0, "statSplitTypeId": 0, "appliedTotal": 18.4, "stats": {"3": 250, "4": 2}},
        {"seasonId": 2026, "scoringPeriodId": 2, "statSourceId": 1, "statSplitTypeId": 0, "appliedTotal": 99, "stats": {"3": 400}},
        {"seasonId": 2026, "scoringPeriodId": 3, "statSourceId": 0, "statSplitTypeId": 0, "appliedTotal": 10, "stats": {"3": 180}},
        {"seasonId": 2026, "scoringPeriodId": 0, "statSourceId": 0, "statSplitTypeId": 0, "appliedTotal": 40, "stats": {"3": 430, "4": 2}},
    ]}
    result = normalize_player(player, 1, 3, raw)
    assert [row["week"] for row in result["weeklyStats"]] == [1, 3]
    assert result["weeklyStats"][0]["points"] == 18.4
    assert result["weeklyStats"][0]["stats"]["Pass yards"] == 250
    assert result["weeklyStats"][0]["stats"]["Pass TD"] == 2
    assert result["weekStats"]["Pass yards"] == 180
    assert result["seasonStats"]["Pass yards"] == 430
    assert "scoreLines" not in result
    assert "scoreLines" not in result["weeklyStats"][0]


def test_score_lines_keep_paid_stats_and_drop_zeros():
    player = SimpleNamespace(playerId=1, name="Player", position="RB", proTeam="BAL",
                             eligibleSlots=["RB"], lineupSlot="RB")
    raw = {"stats": [
        {"seasonId": 2026, "scoringPeriodId": 1, "statSourceId": 0, "statSplitTypeId": 0,
         "appliedTotal": 4, "stats": {"24": 40}, "appliedStats": {"24": 4}},
        {"seasonId": 2026, "scoringPeriodId": 3, "statSourceId": 0, "statSplitTypeId": 0,
         "appliedTotal": 14, "stats": {"24": 80, "25": 1, "41": 5},
         "appliedStats": {"25": 6, "41": 0, "24": 8, "58": 0}},
    ]}
    result = normalize_player(player, 1, 3, raw)
    assert result["scoreLines"] == [
        {"label": "Rush yards", "points": 8, "count": 80},
        {"label": "Rush TD", "points": 6, "count": 1},
    ]
    assert result["weeklyStats"][0]["scoreLines"] == [{"label": "Rush yards", "points": 4, "count": 40}]
    assert result["weeklyStats"][1]["week"] == 3
    assert result["weeklyStats"][1]["scoreLines"] == result["scoreLines"]


def test_defense_score_lines_name_the_points_and_yards_bands():
    player = SimpleNamespace(playerId=1, name="Vikings D/ST", position="D/ST", proTeam="MIN",
                             eligibleSlots=["D/ST"], lineupSlot="D/ST")
    raw = {"stats": [
        {"seasonId": 2026, "scoringPeriodId": 11, "statSourceId": 0, "statSplitTypeId": 0,
         "appliedTotal": 13, "stats": {"96": 1, "99": 1, "89": 1, "128": 1},
         "appliedStats": {"96": 2, "99": 1, "89": 5, "128": 5}},
    ]}
    result = normalize_player(player, 1, 11, raw)
    assert result["scoreLines"] == [
        {"label": "Fumble recoveries", "points": 2, "count": 1},
        {"label": "Sacks", "points": 1, "count": 1},
        {"label": "0 points allowed", "points": 5, "count": 1},
        {"label": "Under 100 yards allowed", "points": 5, "count": 1},
    ]


def test_live_view_keeps_applied_point_lines():
    schedule = [{"home": {"teamId": 1, "rosterForCurrentScoringPeriod": {"entries": [
        {"playerPoolEntry": {"player": {"id": 9, "stats": [{
            "seasonId": 2026, "scoringPeriodId": 6, "statSourceId": 0, "statSplitTypeId": 0,
            "appliedTotal": 8, "stats": {"24": 80}, "appliedStats": {"24": 8, "23": 0},
        }]}}},
    ]}}, "away": {}}]
    view = live_view(schedule, 6)
    assert view["players"][0]["weekStats"]["Rush yards"] == 80
    assert view["players"][0]["scoreLines"] == [{"label": "Rush yards", "points": 8, "count": 80}]


def test_stat_ids_do_not_confuse_yards_and_yards_per_game():
    player = SimpleNamespace(playerId=1, name="Player", position="RB", proTeam="BAL",
                             eligibleSlots=["RB"], lineupSlot="RB")
    raw = {"stats": [{"seasonId": 2026, "scoringPeriodId": 0, "statSourceId": 0,
                      "statSplitTypeId": 0, "appliedTotal": 90, "stats": {"24": 301, "40": 100.33}}]}
    result = normalize_player(player, 1, 3, raw)
    assert result["seasonStats"]["Rush yards"] == 301
    assert result["seasonPoints"] == 90


def test_capture_preserves_season_stats_when_box_scores_only_supply_week():
    boundary = BoundedRequests(1, 2026)
    boundary._capture({"teams": [{"roster": {"entries": [{"playerPoolEntry": {"player": {
        "id": 1, "stats": [{"scoringPeriodId": 0, "statSourceId": 0, "appliedTotal": 30}]}}}]}}]})
    boundary._capture({"schedule": [{"home": {"rosterForCurrentScoringPeriod": {"entries": [{"playerPoolEntry": {"player": {
        "id": 1, "stats": [{"scoringPeriodId": 3, "statSourceId": 0, "appliedTotal": 10}]}}}]}}}]})
    assert len(boundary.raw_players["1"]["stats"]) == 2
    boundary.session.close()


def test_invalid_snapshot_cannot_be_published():
    summary = {"teams": [{"id": "1"}], "matchups": []}
    with pytest.raises(ValueError):
        validate_snapshot(summary, {"players": [{"teamId": "2", "id": "1", "name": "Wrong owner"}]})
    with pytest.raises(ValueError):
        validate_snapshot(summary, {"players": [{"teamId": "1", "id": "1", "name": "x" * 1_010_000}]})


def test_requests_have_timeouts_and_do_not_retry_auth_failures(monkeypatch):
    import requests
    calls = []
    boundary = BoundedRequests(1, 2026)

    def denied(*args, **kwargs):
        calls.append(kwargs)
        response = requests.Response()
        response.status_code = 403
        response.url = "https://espn.example/league"
        return response

    monkeypatch.setattr(boundary.session, "get", denied)
    with pytest.raises(requests.HTTPError):
        boundary.league_get()
    assert len(calls) == 1
    assert calls[0]["timeout"] == (3, 10)
    boundary.session.close()


def test_week_history_uses_scoring_period_points_and_keeps_future_scores_absent():
    boundary = BoundedRequests(1, 2026)
    boundary.raw_settings = {'scheduleSettings': {'matchupPeriods': {'1': [1], '2': [2], '3': [3]}}}
    boundary.raw_schedule = {
        '1': {'id':1,'matchupPeriodId':1,'winner':'HOME','home':{'teamId':1,'totalPoints':100,'pointsByScoringPeriod':{'1':100}},'away':{'teamId':2,'totalPoints':80,'pointsByScoringPeriod':{'1':80}}},
        '2': {'id':2,'matchupPeriodId':2,'winner':'UNDECIDED','home':{'teamId':1,'totalPoints':0,'totalPointsLive':17,'pointsByScoringPeriod':{'2':17}},'away':{'teamId':2,'totalPoints':0,'totalPointsLive':0,'pointsByScoringPeriod':{'2':0}}},
        '3': {'id':3,'matchupPeriodId':3,'winner':'UNDECIDED','home':{'teamId':1,'totalPoints':0},'away':{'teamId':2,'totalPoints':0}},
    }
    rows=weekly_matchups(boundary,2)
    assert len(rows)==3
    assert rows[0]['status']=='final'
    assert rows[1]['status']=='live'
    assert rows[1]['homeScore']==17
    assert rows[1]['awayScore']==0
    assert rows[2]['status']=='pending'
    assert (rows[2]['homeTeamId'], rows[2]['awayTeamId']) == ('1', '2')
    assert rows[2]['homeScore'] is None and rows[2]['awayScore'] is None
    assert rows[2]['homeProjected'] is None and rows[2]['awayProjected'] is None
    boundary.session.close()


def test_future_weeks_are_published_as_pending_and_unset_playoff_slots_are_left_out():
    boundary = BoundedRequests(1, 2026)
    boundary.raw_settings = {'scheduleSettings': {'matchupPeriods': {'1': [1], '5': [5], '15': [15, 16]}}}
    boundary.raw_schedule = {
        '1': {'id':1,'matchupPeriodId':1,'winner':'UNDECIDED','home':{'teamId':1},'away':{'teamId':2}},
        '9': {'id':9,'matchupPeriodId':5,'winner':'UNDECIDED','home':{'teamId':3,'totalPoints':0},'away':{'teamId':1,'totalPoints':0}},
        '70': {'id':70,'matchupPeriodId':15,'winner':'UNDECIDED','home':{},'away':{}},
    }
    rows=weekly_matchups(boundary,1)
    assert [(row['week'], row['status']) for row in rows] == [(1, 'live'), (5, 'pending')]
    assert rows[1]['homeTeamId'] == '3' and rows[1]['homeScore'] is None
    boundary.session.close()


def _matchup(week, status, home_projected, away_projected, teams=("1", "2")):
    return {
        "id": f"{week}-9", "week": week, "status": status,
        "homeTeamId": teams[0], "awayTeamId": teams[1],
        "homeScore": 80, "awayScore": 70,
        "homeProjected": home_projected, "awayProjected": away_projected,
    }


def test_a_later_refresh_keeps_projections_espn_stops_sending():
    store = MemoryStore()
    stage = {"rows": [
        _matchup(4, "final", 110.5, 95),
        _matchup(5, "live", 101, 99),
    ]}

    def fetch(_slug):
        return {"teams": [{"id": "1"}], "weeklyMatchups": [dict(row) for row in stage["rows"]]}, {"players": []}

    sync_leagues(store, fetch)
    stage["rows"] = [
        _matchup(4, "final", None, None),
        _matchup(5, "live", 104, 88),
    ]
    sync_leagues(store, fetch)
    rows = {row["week"]: row for row in store.snapshots["premier"][0]["weeklyMatchups"]}
    assert rows[4]["homeProjected"] == 110.5 and rows[4]["awayProjected"] == 95
    assert rows[5]["homeProjected"] == 104 and rows[5]["awayProjected"] == 88

    stage["rows"] = [
        _matchup(4, "final", None, None),
        _matchup(5, "final", None, None),
        _matchup(6, "live", 90, None),
    ]
    sync_leagues(store, fetch)
    stage["rows"] = [
        _matchup(4, "final", None, None),
        _matchup(5, "final", None, None),
        _matchup(6, "live", None, None),
        _matchup(4, "final", None, None, teams=("1", "3")),
    ]
    sync_leagues(store, fetch)
    rows = { (row["week"], row["awayTeamId"]): row for row in store.snapshots["premier"][0]["weeklyMatchups"] }
    assert rows[(4, "2")]["homeProjected"] == 110.5 and rows[(4, "2")]["awayProjected"] == 95
    assert rows[(5, "2")]["homeProjected"] == 104 and rows[(5, "2")]["awayProjected"] == 88
    assert rows[(6, "2")]["homeProjected"] == 90 and rows[(6, "2")]["awayProjected"] is None
    assert rows[(4, "3")]["homeProjected"] is None and rows[(4, "3")]["awayProjected"] is None


def test_retain_projections_leaves_a_first_snapshot_unchanged():
    summary = {"weeklyMatchups": [_matchup(1, "live", None, None)]}
    retain_projections(None, summary)
    assert summary["weeklyMatchups"][0]["homeProjected"] is None


def test_a_finished_score_stays_in_the_snapshot_and_the_season_archive():
    store = MemoryStore()
    stage = {"rows": [{
        "id": "5-1", "week": 5, "status": "final",
        "homeTeamId": "29", "awayTeamId": "12",
        "homeScore": 158, "awayScore": 110,
        "homeProjected": 140.5, "awayProjected": 100,
    }]}

    def fetch(slug):
        summary = {
            "season": 2026, "slug": slug, "week": 6, "updatedAt": "later", "completedWeeks": 5,
            "teams": [{"id": "29", "name": "Club", "wins": 3, "losses": 2, "ties": 0, "pointsFor": 600, "pointsAgainst": 500}],
            "weeklyMatchups": [dict(row) for row in stage["rows"]],
        }
        if slug != "league-one":
            summary["teams"] = [{"id": "1", "name": "Other", "wins": 0, "losses": 0, "ties": 0, "pointsFor": 0}]
            summary["weeklyMatchups"] = []
        return summary, {"players": []}

    sync_leagues(store, fetch)
    saved = {row["week"]: row for row in store.history[2026]["leagues"]["league-one"]["weeklyMatchups"]}
    assert saved[5]["homeScore"] == 158 and saved[5]["homeManager"] == "RonniColin"
    assert saved[5]["awayManager"] == "Joe"
    assert "homeProjected" not in saved[5]

    stage["rows"] = [{
        "id": "6-1", "week": 6, "status": "live",
        "homeTeamId": "29", "awayTeamId": "12",
        "homeScore": 40, "awayScore": None,
        "homeProjected": None, "awayProjected": None,
    }]
    sync_leagues(store, fetch)
    rows = {row["week"]: row for row in store.snapshots["league-one"][0]["weeklyMatchups"]}
    assert rows[5]["homeScore"] == 158 and rows[5]["status"] == "final"
    assert rows[5]["homeProjected"] == 140.5
    assert rows[6]["status"] == "live" and rows[6]["awayScore"] is None
    kept = {row["week"]: row for row in store.history[2026]["leagues"]["league-one"]["weeklyMatchups"]}
    assert kept[5]["homeScore"] == 158 and kept[5]["homeManager"] == "RonniColin"
    assert kept[6]["homeScore"] == 40 and kept[6]["awayScore"] is None


KICK = "2026-10-18T17:00:00Z"
BEFORE = datetime(2026, 10, 18, 16, 0, tzinfo=timezone.utc)
AFTER = datetime(2026, 10, 18, 17, 0, tzinfo=timezone.utc)


def _watch(status, kickoff=KICK, player_id="100", slot="WR", group="starter", points=0):
    return {
        "week": 7,
        "updatedAt": "2026-10-18T16:00:00Z",
        "players": [{
            "id": player_id, "teamId": "16", "name": "Out Wide", "position": "WR", "proTeam": "BUF",
            "slot": slot, "group": group, "injuryStatus": status, "kickoff": kickoff, "weekPoints": points,
        }],
        "weeklyLineups": [{"week": 7, "teamId": "16", "players": [
            {"id": player_id, "name": "Out Wide", "position": "WR", "proTeam": "BUF", "slot": slot, "points": points},
        ]}],
    }


def _only(roster):
    return roster["weeklyLineups"][0]["players"][0]


def test_an_out_starter_is_not_locked_before_kickoff():
    roster = _watch("OUT", points=0)
    retain_lineup_locks(None, roster, BEFORE)
    player = _only(roster)
    assert "locked" not in player
    assert player["preKickoff"]["status"] == "OUT"
    assert player["kickoff"] == KICK
    assert player["points"] == 0


def test_out_and_ir_lock_at_kickoff_and_other_statuses_do_not():
    roster = _watch("OUT")
    roster["players"].append({
        "id": "9", "teamId": "16", "name": "Reserve", "position": "RB", "proTeam": "BUF",
        "slot": "IR", "group": "ir", "injuryStatus": "INJURY_RESERVE", "kickoff": KICK,
    })
    retain_lineup_locks(None, roster, BEFORE)
    previous = copy.deepcopy(roster)
    roster["updatedAt"] = "2026-10-18T17:00:00Z"
    retain_lineup_locks(previous, roster, AFTER)
    assert _only(roster)["locked"] == {"reason": "out", "at": KICK}
    assert "preKickoff" not in _only(roster)
    assert [player["id"] for player in roster["weeklyLineups"][0]["players"]] == ["100"]

    for status in ("QUESTIONABLE", "DOUBTFUL", "SUSPENSION", "out", None):
        fresh = _watch(status)
        retain_lineup_locks(None, fresh, BEFORE)
        retain_lineup_locks(copy.deepcopy(fresh), fresh, AFTER)
        assert "locked" not in _only(fresh)

    reserved = _watch("INJURY_RESERVE")
    retain_lineup_locks(None, reserved, BEFORE)
    retain_lineup_locks(copy.deepcopy(reserved), reserved, AFTER)
    assert _only(reserved)["locked"]["reason"] == "ir"


def test_a_status_seen_only_after_kickoff_is_not_a_lock():
    roster = _watch("OUT", points=0)
    retain_lineup_locks(None, roster, AFTER)
    assert "locked" not in _only(roster)
    assert "preKickoff" not in _only(roster)


def test_an_out_tag_cleared_before_kickoff_is_not_locked():
    roster = _watch("OUT")
    retain_lineup_locks(None, roster, BEFORE)
    roster["players"][0]["injuryStatus"] = None
    roster["updatedAt"] = "2026-10-18T16:30:00Z"
    retain_lineup_locks(copy.deepcopy(roster), roster, datetime(2026, 10, 18, 16, 30, tzinfo=timezone.utc))
    assert _only(roster)["preKickoff"]["status"] == "ACTIVE"
    retain_lineup_locks(copy.deepcopy(roster), roster, AFTER)
    assert "locked" not in _only(roster)


def test_a_lock_survives_a_later_lineup_that_drops_the_player_and_the_week():
    roster = _watch("OUT")
    retain_lineup_locks(None, roster, BEFORE)
    retain_lineup_locks(copy.deepcopy(roster), roster, AFTER)
    locked = copy.deepcopy(roster)
    roster["players"][0]["injuryStatus"] = "ACTIVE"
    roster["weeklyLineups"][0]["players"] = []
    retain_lineup_locks(locked, roster, AFTER)
    assert _only(roster)["locked"]["reason"] == "out"

    roster["week"] = 8
    roster["weeklyLineups"] = [{"week": 8, "teamId": "16", "players": [
        {"id": "200", "name": "Next", "position": "QB", "proTeam": "BUF", "slot": "QB", "points": None},
    ]}]
    retain_lineup_locks(copy.deepcopy(roster) | {"weeklyLineups": locked["weeklyLineups"]}, roster, AFTER)
    weeks = {row["week"]: row for row in roster["weeklyLineups"]}
    assert weeks[7]["players"][0]["locked"]["reason"] == "out"
    assert "locked" not in weeks[8]["players"][0]


def test_a_missing_kickoff_never_becomes_a_lock():
    roster = _watch("OUT", kickoff=None)
    retain_lineup_locks(None, roster, BEFORE)
    assert _only(roster)["preKickoff"]["status"] == "OUT"
    assert "kickoff" not in _only(roster)
    roster["week"] = 8
    retain_lineup_locks(copy.deepcopy(roster), roster, AFTER)
    assert "locked" not in _only(roster)
    assert "preKickoff" not in _only(roster)


def test_sync_reads_the_previous_roster_when_it_locks_a_starter():
    store = MemoryStore()
    stage = {"roster": _watch("OUT"), "now": BEFORE}

    def fetch(slug):
        if slug != "premier":
            return {"teams": [{"id": "1"}]}, {"players": []}
        return {"teams": [{"id": "16"}], "weeklyMatchups": []}, copy.deepcopy(stage["roster"])

    sync_leagues(store, fetch, now=stage["now"])
    assert "locked" not in store.snapshots["premier"][1]["weeklyLineups"][0]["players"][0]
    stage["now"] = AFTER
    stage["roster"]["players"][0]["injuryStatus"] = "ACTIVE"
    stage["roster"]["updatedAt"] = "2026-10-18T17:00:00Z"
    sync_leagues(store, fetch, now=stage["now"])
    locked = store.snapshots["premier"][1]["weeklyLineups"][0]["players"][0]
    assert locked["locked"] == {"reason": "out", "at": KICK}
    assert locked["points"] == 0


def test_roster_under_firestore_limit_is_accepted_even_when_json_is_larger():
    # Short numbers and repeated keys make JSON longer than Firestore's stored size. A 760 KB JSON roster still fits.
    summary = {"teams": [{"id": "1"}], "matchups": []}
    players = [{"teamId": "1", "id": str(i), "name": "Player", "weeklyStats": [{"week": w, "points": 1} for w in range(14)]} for i in range(1, 2000)]
    roster = {"players": players}
    assert len(json.dumps(roster).encode()) > 700_000
    validate_snapshot(summary, roster)


def test_snapshot_near_the_firestore_limit_logs_a_warning(caplog):
    summary = {"slug": "premier", "teams": [{"id": "1"}], "matchups": []}
    with caplog.at_level("WARNING"):
        validate_snapshot(summary, {"players": [{"teamId": "1", "id": "1", "name": "x" * 900_000}]})
    assert "premier snapshot is" in caplog.text
