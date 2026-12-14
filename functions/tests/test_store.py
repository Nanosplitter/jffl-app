import copy
from unittest import mock


class Snap:
    def __init__(self, data): self._d = copy.deepcopy(data); self.exists = data is not None
    def to_dict(self): return copy.deepcopy(self._d)
class Ref:
    def __init__(self, db, path): self.db, self.path = db, path
    def get(self, transaction=None): return Snap(self.db.data.get(self.path))
    def set(self, d): self.db.data[self.path] = copy.deepcopy(d)
class Coll:
    def __init__(self, db, name): self.db, self.name = db, name
    def document(self, id): return Ref(self.db, f"{self.name}/{id}")
class Batch:
    def __init__(self, db): self.db, self.ops = db, []
    def set(self, ref, d): self.ops.append((ref.path, copy.deepcopy(d)))
    def commit(self):
        self.db.writes.append([p for p, _ in self.ops])
        for p, d in self.ops: self.db.data[p] = d
class DB:
    def __init__(self): self.data, self.writes = {}, []
    def collection(self, n): return Coll(self, n)
    def batch(self): return Batch(self)
    def get_all(self, refs): return [r.get() for r in refs]



with mock.patch("firebase_admin.initialize_app"):
    import main


def _roster():
    return {
        "schemaVersion": 1, "slug": "premier", "season": 2026, "week": 2, "updatedAt": "t",
        "players": [{"teamId": "1", "id": "9", "name": "Pat", "weeklyStats": [
            {"week": 1, "points": 10, "stats": {}}, {"week": 2, "points": 3, "stats": {}}]}],
        "weeklyLineups": [{"week": 1, "teamId": "1", "players": []}, {"week": 2, "teamId": "1", "players": []}],
    }


def test_store_keeps_each_week_in_its_own_document_and_reads_the_roster_back_whole():
    db = DB()
    store = main.FirestoreStore(db)
    db.data["publicRosters/premier"] = _roster()  # written before the split
    assert store.latest_roster("premier") == _roster()
    store.publish("premier", {"slug": "premier"}, store.latest_roster("premier"))
    assert "weeklyLineups" not in db.data["publicRosters/premier"]
    assert db.data["publicRosters/premier"]["weeks"] == [1, 2]
    assert store.latest_roster("premier") == _roster()

    live = store.latest_roster("premier")
    live["players"][0]["weeklyStats"][1]["points"] = 7
    store.publish("premier", {"slug": "premier"}, live)
    assert db.writes[-1] == ["publicRosterWeeks/2026-premier-2", "publicLeagues/premier", "publicRosters/premier"]


def test_a_refresh_without_an_earlier_week_never_erases_it():
    db = DB()
    store = main.FirestoreStore(db)
    store.publish("premier", {"slug": "premier"}, _roster())
    later = _roster()
    later["players"][0]["weeklyStats"] = [{"week": 3, "points": 1, "stats": {}}]
    later["weeklyLineups"] = []
    store.publish("premier", {"slug": "premier"}, later)
    assert [row["week"] for row in store.latest_roster("premier")["players"][0]["weeklyStats"]] == [1, 2, 3]
    assert db.data["publicRosterWeeks/2026-premier-1"]["lineups"]


def test_a_new_season_starts_its_own_weeks():
    db = DB()
    store = main.FirestoreStore(db)
    store.publish("premier", {"slug": "premier"}, _roster())
    next_season = {**_roster(), "season": 2027}
    next_season["players"][0]["weeklyStats"] = [{"week": 1, "points": 2, "stats": {}}]
    next_season["weeklyLineups"] = []
    store.publish("premier", {"slug": "premier"}, next_season)
    assert db.data["publicRosters/premier"]["weeks"] == [1]
    assert "publicRosterWeeks/2026-premier-2" in db.data
