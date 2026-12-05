from espn_adapter import fetch_free_agents, normalize_free_agent
from league_config import SEASON
from sync_service import retain_free_agents


def _entry(player_id=4431459, status="FREEAGENT", season_total=51.0, projected=6.5):
    return {
        "id": player_id,
        "status": status,
        "onTeamId": 0,
        "player": {
            "id": player_id,
            "fullName": "Tyler Warren",
            "defaultPositionId": 4,
            "eligibleSlots": [6, 3, 5, 7, 20, 21, 23],
            "proTeamId": 11,
            "injuryStatus": "ACTIVE",
            "ownership": {"percentOwned": 89.1832},
            "stats": [
                {"seasonId": SEASON, "scoringPeriodId": 0, "statSourceId": 0, "statSplitTypeId": 0, "appliedTotal": season_total, "appliedAverage": 5.1},
                {"seasonId": SEASON, "scoringPeriodId": 13, "statSourceId": 1, "statSplitTypeId": 1, "appliedTotal": projected},
                {"seasonId": SEASON - 1, "scoringPeriodId": 0, "statSourceId": 0, "statSplitTypeId": 0, "appliedTotal": 103.0},
            ],
        },
    }


def test_normalize_free_agent_keeps_league_numbers_and_missing_values():
    row = normalize_free_agent(_entry(status="WAIVERS"), 13)
    assert row["id"] == "4431459"
    assert row["name"] == "Tyler Warren"
    assert row["position"] == "TE"
    assert row["proTeam"] == "IND"
    assert row["status"] == "waivers"
    assert row["seasonPoints"] == 51.0
    assert row["averagePoints"] == 5.1
    assert row["projectedPoints"] == 6.5
    assert row["weekPoints"] is None
    assert row["percentOwned"] == 89.2


def test_normalize_free_agent_skips_unreadable_rows():
    assert normalize_free_agent({}, 13) is None
    assert normalize_free_agent({"player": {"id": 1}}, 13) is None


class FakeBoundary:
    def __init__(self, payload):
        self.payload = payload
        self.calls = []

    def league_get(self, params=None, headers=None, extend=""):
        self.calls.append((params, headers))
        return self.payload


def test_fetch_free_agents_reads_once_and_drops_duplicates():
    boundary = FakeBoundary({"players": [_entry(), _entry(), _entry(player_id=7, season_total=10.0)]})
    rows = fetch_free_agents(boundary, 13)
    assert [row["id"] for row in rows] == ["4431459", "7"]
    assert len(boundary.calls) == 1
    params, headers = boundary.calls[0]
    assert params == {"view": "kona_player_info", "scoringPeriodId": 13}
    assert "FREEAGENT" in headers["x-fantasy-filter"]


def test_retain_free_agents_keeps_last_good_list_only_when_missing():
    previous = {"freeAgents": [{"id": "1"}], "freeAgentsAt": "2026-12-01T00:00:00Z"}
    missing = {"players": []}
    retain_free_agents(previous, missing)
    assert missing["freeAgents"] == [{"id": "1"}]
    assert missing["freeAgentsAt"] == "2026-12-01T00:00:00Z"
    fresh = {"players": [], "freeAgents": [{"id": "2"}]}
    retain_free_agents(previous, fresh)
    assert fresh["freeAgents"] == [{"id": "2"}]
    retain_free_agents(None, {"players": []})
