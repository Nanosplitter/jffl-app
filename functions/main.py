import json
import logging
import sys
import uuid
from datetime import datetime, timedelta, timezone

from firebase_admin import initialize_app, firestore
from firebase_functions import https_fn, options, scheduler_fn
from google.cloud.firestore_v1 import transactional

from cadence import decide
from history_archive import fold_public_history
from roster_weeks import COLLECTION as ROSTER_WEEKS, join_roster, merge_week, split_roster, week_id
from sync_service import begin_nudge, finish_nudge, run_scheduled

class _CloudLogFormatter(logging.Formatter):
    """One JSON line per record, so Cloud Logging sees the real severity and alerts can match errors."""

    def format(self, record):
        return json.dumps({"severity": record.levelname, "message": record.getMessage()})


_handler = logging.StreamHandler(sys.stdout)
_handler.setFormatter(_CloudLogFormatter())
logging.basicConfig(level=logging.INFO, handlers=[_handler], force=True)

initialize_app()
options.set_global_options(region="us-east1", memory=options.MemoryOption.MB_512,
                           cpu=1, min_instances=0, max_instances=1, concurrency=1, timeout_sec=300)


class FirestoreStore:
    def __init__(self, db):
        self.db = db

    def latest(self, slug):
        snapshot = self.db.collection("publicLeagues").document(slug).get()
        return snapshot.to_dict() if snapshot.exists else None

    def _weeks(self, season, slug, weeks):
        refs = [self.db.collection(ROSTER_WEEKS).document(week_id(season, slug, week)) for week in weeks]
        found = {}
        for snapshot in self.db.get_all(refs) if refs else []:
            if snapshot.exists:
                document = snapshot.to_dict()
                found[document.get("week")] = document
        return found

    def latest_roster(self, slug):
        snapshot = self.db.collection("publicRosters").document(slug).get()
        if not snapshot.exists:
            return None
        main = snapshot.to_dict()
        if "weeks" not in main:
            return main
        return join_roster(main, self._weeks(main.get("season"), slug, main.get("weeks") or []).values())

    def publish(self, slug, summary, roster):
        """The roster and each changed week go out together, so a reader never sees a roster without its weeks."""
        main, weeks = split_roster(roster)
        season = main.get("season")
        previous = self.db.collection("publicRosters").document(slug).get()
        previous = previous.to_dict() if previous.exists else {}
        if previous.get("season") == season:
            main["weeks"] = sorted(set(main["weeks"]) | {w for w in previous.get("weeks") or [] if isinstance(w, int)})
        stored = self._weeks(season, slug, sorted(weeks))
        batch = self.db.batch()
        for week, document in weeks.items():
            merged = merge_week(stored.get(week), document)
            if merged != stored.get(week):
                batch.set(self.db.collection(ROSTER_WEEKS).document(week_id(season, slug, week)), merged)
        batch.set(self.db.collection("publicLeagues").document(slug), summary)
        batch.set(self.db.collection("publicRosters").document(slug), main)
        batch.commit()

    def latest_live(self, slug):
        snapshot = self.db.collection("publicLive").document(slug).get()
        return snapshot.to_dict() if snapshot.exists else None

    def publish_live(self, slug, document):
        self.db.collection("publicLive").document(slug).set(document)

    def publish_live_week(self, season, slug, week, document):
        self.db.collection("publicLiveWeeks").document(f"{season}-{slug}-{week}").set(document)

    def fold_history(self, summary):
        season = summary.get("season")
        if not isinstance(season, int):
            return
        ref = self.db.collection("publicHistory").document(str(season))
        snapshot = ref.get()
        folded = fold_public_history(snapshot.to_dict() if snapshot.exists else None, summary)
        if folded:
            ref.set(folded)

    def touch_freshness(self, slug, stamp):
        """A live check found nothing new. The published time still moves, so a quiet stretch is not a delay."""
        fields = {"updatedAt": stamp, "lastAttemptAt": stamp, "refreshStatus": "ok"}
        batch = self.db.batch()
        for collection in ("publicLeagues", "publicRosters"):
            batch.update(self.db.collection(collection).document(slug), fields)
        batch.commit()

    def mark_failed(self, slug, stamp):
        # Update only existing snapshots; no incomplete documents on first-run failure.
        batch = self.db.batch()
        for collection in ("publicLeagues", "publicRosters"):
            ref = self.db.collection(collection).document(slug)
            if ref.get().exists:
                batch.update(ref, {"refreshStatus": "error", "lastAttemptAt": stamp})
        batch.commit()

    def slate(self):
        snapshot = self.db.collection("_sync").document("slate").get()
        return snapshot.to_dict() if snapshot.exists else None

    def save_slate(self, document):
        self.db.collection("_sync").document("slate").set(document)

    def audience_seen(self):
        snapshot = self.db.collection("_sync").document("audience").get()
        if not snapshot.exists:
            return None
        return (snapshot.to_dict() or {}).get("lastSeen")

    def mark_audience(self, stamp):
        self.db.collection("_sync").document("audience").set({"lastSeen": stamp})


@transactional
def acquire_lease(transaction, reference, token):
    current = reference.get(transaction=transaction)
    now = datetime.now(timezone.utc)
    if current.exists and current.to_dict().get("expiresAt", now) > now:
        return False
    transaction.set(reference, {"token": token, "expiresAt": now + timedelta(seconds=315)})
    return True


@transactional
def release_lease(transaction, reference, token):
    current = reference.get(transaction=transaction)
    if current.exists and current.to_dict().get("token") == token:
        transaction.delete(reference)


def _run_locked(db, work):
    reference = db.collection("_sync").document("lease")
    token = str(uuid.uuid4())
    if not acquire_lease(db.transaction(), reference, token):
        return False
    try:
        work()
        return True
    finally:
        release_lease(db.transaction(), reference, token)


@scheduler_fn.on_schedule(schedule="every 1 minutes", timezone="America/New_York", retry_count=0)
def refresh_jffl(event: scheduler_fn.ScheduledEvent) -> None:
    del event
    db = firestore.client()
    store = FirestoreStore(db)
    now = datetime.now(timezone.utc)
    if decide(now, store.slate(), store.audience_seen(), "scheduler") == "skip":
        return
    _run_locked(db, lambda: run_scheduled(store))


@https_fn.on_request(invoker="public")
def nudge_jffl(req: https_fn.Request) -> https_fn.Response:
    """An open tab asks for a live tick. The body is ignored and ESPN stays here."""
    if req.method != "POST":
        return https_fn.Response("", status=405)
    try:
        db = firestore.client()
        store = FirestoreStore(db)
        if begin_nudge(store) != "live":
            return https_fn.Response("", status=204)

        def work():
            finish_nudge(store)

        _run_locked(db, work)
    except Exception as error:
        logging.error("JFFL nudge failed (%s)", type(error).__name__)
    return https_fn.Response("", status=204)
