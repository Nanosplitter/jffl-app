import copy

from roster_weeks import join_roster, merge_week, split_roster


def _roster():
    return {
        "schemaVersion": 1, "slug": "premier", "season": 2026, "week": 2, "updatedAt": "t",
        "players": [
            {"teamId": "1", "id": "9", "name": "Pat", "weeklyStats": [
                {"week": 1, "points": 10, "stats": {"Pass TD": 1}},
                {"week": 2, "points": 3, "stats": {}},
            ]},
            {"teamId": "2", "id": "-16008", "name": "Lions D/ST", "weeklyStats": [{"week": 2, "points": 4, "stats": {}}]},
        ],
        "weeklyLineups": [
            {"week": 1, "teamId": "1", "players": [{"id": "9", "points": 10}]},
            {"week": 2, "teamId": "1", "players": [{"id": "9", "points": 3}]},
        ],
    }


def test_split_roster_holds_no_weekly_history_and_join_restores_it_exactly():
    roster = _roster()
    main, weeks = split_roster(roster)
    assert "weeklyLineups" not in main and all("weeklyStats" not in p for p in main["players"])
    assert main["weeks"] == [1, 2]
    assert weeks[2]["stats"] == [{"id": "9", "week": 2, "points": 3, "stats": {}}, {"id": "-16008", "week": 2, "points": 4, "stats": {}}]
    assert weeks[1]["lineups"] == [roster["weeklyLineups"][0]]
    assert join_roster(main, [weeks[2], weeks[1]]) == roster


def test_roster_written_before_the_split_is_read_as_it_is():
    roster = _roster()
    assert join_roster(roster, []) == roster


def test_a_refresh_keeps_dropped_players_and_missing_lineups_in_earlier_weeks():
    _, before = split_roster(_roster())
    later = _roster()
    later["players"] = [later["players"][0]]
    later["weeklyLineups"] = [later["weeklyLineups"][1]]
    _, after = split_roster(later)
    week2 = merge_week(before[2], after[2])
    assert {row["id"] for row in week2["stats"]} == {"9", "-16008"}
    assert merge_week(before[1], after[1])["lineups"] == before[1]["lineups"]


def test_a_new_week_never_replaces_an_earlier_week():
    main, weeks = split_roster(_roster())
    next_week = copy.deepcopy(_roster())
    for player in next_week["players"]:
        player["weeklyStats"] = [{"week": 3, "points": 1, "stats": {}}]
    next_week["weeklyLineups"] = []
    _, newer = split_roster(next_week)
    assert sorted(newer) == [3]
    joined = join_roster({**main, "weeks": [1, 2, 3]}, [*weeks.values(), *newer.values()])
    assert [row["week"] for row in joined["players"][0]["weeklyStats"]] == [1, 2, 3]
