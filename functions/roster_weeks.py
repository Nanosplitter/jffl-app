"""Each week's player stats and lineups live in their own document, so the roster never grows over a season.

publicRosters/{slug} keeps the current roster and `weeks`, the weeks that have a document.
publicRosterWeeks/{season}-{slug}-{week} keeps that week's stat lines (`stats`) and lineups (`lineups`).
Readers join them back into the same shape the roster always had.
"""
import copy

COLLECTION = "publicRosterWeeks"


def week_id(season, slug, week):
    return f"{season}-{slug}-{week}"


def _week(value):
    return value if isinstance(value, int) and not isinstance(value, bool) and value > 0 else None


def split_roster(roster):
    """Returns the roster without weekly history, and {week: document} for each week it held."""
    main = copy.deepcopy(roster)
    weeks = {}

    def doc(week):
        return weeks.setdefault(week, {"schemaVersion": 1, "slug": roster.get("slug"), "season": roster.get("season"),
                                       "week": week, "stats": [], "lineups": []})

    for player in main.get("players") or []:
        if not isinstance(player, dict):
            continue
        for row in player.pop("weeklyStats", None) or []:
            week = _week(row.get("week")) if isinstance(row, dict) else None
            if week is not None:
                doc(week)["stats"].append({"id": player.get("id"), **row})
    for lineup in main.pop("weeklyLineups", None) or []:
        week = _week(lineup.get("week")) if isinstance(lineup, dict) else None
        if week is not None:
            doc(week)["lineups"].append(lineup)
    main["weeks"] = sorted(weeks)
    return main, weeks


def merge_week(previous, incoming):
    """A refresh replaces the rows it has. Stats of players no longer rostered, and lineups it lacks, are kept."""
    if not isinstance(previous, dict):
        return incoming
    merged = copy.deepcopy(incoming)
    present = {str(row.get("id")) for row in merged["stats"]}
    merged["stats"] += [row for row in previous.get("stats") or [] if isinstance(row, dict) and str(row.get("id")) not in present]
    teams = {str(row.get("teamId")) for row in merged["lineups"]}
    merged["lineups"] += [row for row in previous.get("lineups") or [] if isinstance(row, dict) and str(row.get("teamId")) not in teams]
    return merged


def join_roster(main, week_docs):
    """The roster as one document again: weeklyStats on each player and weeklyLineups, both in week order."""
    if not isinstance(main, dict):
        return main
    if "weeks" not in main:
        return main  # Written before weeks were split out; it still holds its own history.
    roster = copy.deepcopy(main)
    docs = sorted((d for d in week_docs or [] if isinstance(d, dict) and _week(d.get("week")) is not None), key=lambda d: d["week"])
    stats = {}
    lineups = []
    for document in docs:
        for row in document.get("stats") or []:
            if isinstance(row, dict):
                line = {key: value for key, value in row.items() if key != "id"}
                stats.setdefault(str(row.get("id")), []).append(line)
        lineups += [row for row in document.get("lineups") or [] if isinstance(row, dict)]
    for player in roster.get("players") or []:
        if isinstance(player, dict):
            player["weeklyStats"] = copy.deepcopy(stats.get(str(player.get("id")), []))
    roster["weeklyLineups"] = lineups
    del roster["weeks"]
    return roster
