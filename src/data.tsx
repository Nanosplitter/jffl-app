import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { connectFirestoreEmulator, doc, getFirestore, onSnapshot } from 'firebase/firestore';
import { isSavedHistory, type SavedHistory } from './history/savedSeason.ts';
import { getFirebaseApp } from './firebaseApp';
import { joinRosterWeeks, rosterWeekId, rosterWeeks, ROSTER_WEEKS, type StoredRoster } from './rosterWeeks';
import { LEAGUES, type LeagueLiveSnapshot, type LeagueRosterSnapshot, type LeagueSlug, type LeagueSummary } from './types';

type State<T> = { data: T | null; loading: boolean; error: boolean };
const empty = <T,>(): State<T> => ({ data: null, loading: true, error: false });
const firebaseApp = getFirebaseApp();
const db = firebaseApp ? getFirestore(firebaseApp) : null;
if (db && import.meta.env.DEV && import.meta.env.VITE_USE_EMULATORS === 'true') connectFirestoreEmulator(db, '127.0.0.1', 8080);

type LocalData = { summaries: Record<LeagueSlug, LeagueSummary>; rosters: Record<LeagueSlug, LeagueRosterSnapshot>; live?: Partial<Record<LeagueSlug, unknown>> };
let localPromise: Promise<LocalData> | null = null;
function readLocal() {
  return localPromise ??= fetch('/__local-data').then(async response => {
    if (!response.ok) throw new Error('Live development snapshot is unavailable');
    return response.json() as Promise<LocalData>;
  });
}

function watch<T>(collection: string, slug: LeagueSlug, receive: (value: T | null) => void, fail: () => void) {
  if (db) return onSnapshot(doc(db, collection, slug), snapshot => {
    const value = snapshot.exists() ? snapshot.data() : null;
    if (value && (value.schemaVersion !== 1 || value.slug !== slug || typeof value.updatedAt !== 'string'
      || (collection === 'publicLeagues' ? !Array.isArray(value.teams) || !Array.isArray(value.matchups) || !Array.isArray(value.scoring) : !Array.isArray(value.players)))) { fail(); return; }
    receive(value as T | null);
  }, fail);
  let cancelled = false;
  if (import.meta.env.DEV) readLocal().then(data => {
    if (!cancelled) receive((collection === 'publicLeagues' ? data.summaries[slug] : data.rosters[slug]) as T);
  }).catch(() => { if (!cancelled) fail(); });
  else fail();
  return () => { cancelled = true; };
}

const SummaryContext = createContext<Record<LeagueSlug, State<LeagueSummary>>>({
  premier: empty(), championship: empty(), 'league-one': empty(),
});

export function DataProvider({ children }: { children: ReactNode }) {
  const [summaries, setSummaries] = useState<Record<LeagueSlug, State<LeagueSummary>>>({
    premier: empty(), championship: empty(), 'league-one': empty(),
  });
  useEffect(() => {
    preloadLive();
    const stops = LEAGUES.map(({ slug }) => watch<LeagueSummary>('publicLeagues', slug,
      data => setSummaries(previous => ({ ...previous, [slug]: { data, loading: false, error: !data } })),
      () => setSummaries(previous => ({ ...previous, [slug]: { ...previous[slug], loading: false, error: true } }))));
    return () => stops.forEach(stop => stop());
  }, []);
  return <SummaryContext value={summaries}>{children}</SummaryContext>;
}
export const useSummaries = () => useContext(SummaryContext);

export function useRosters(slugs: LeagueSlug[]) {
  const key = slugs.join(',');
  const [states, setStates] = useState<Partial<Record<LeagueSlug, State<LeagueRosterSnapshot>>>>({});
  useEffect(() => {
    const selected = key.split(',').filter(Boolean) as LeagueSlug[];
    const stops = selected.map(slug => {
      setStates(previous => ({ ...previous, [slug]: previous[slug] ?? empty() }));
      const fail = () => setStates(previous => ({ ...previous, [slug]: { ...previous[slug] ?? empty(), loading: false, error: true } }));
      const receive = (data: LeagueRosterSnapshot | null) => setStates(previous => ({ ...previous, [slug]: { data, loading: false, error: !data } }));
      // Each week lives in its own document. Show the roster once every week it lists has arrived.
      let main: StoredRoster | null = null;
      const weekDocs = new Map<number, unknown>();
      const weekStops = new Map<number, () => void>();
      const emit = () => {
        if (!main) return receive(null);
        const weeks = rosterWeeks(main);
        if (weeks.every(week => weekDocs.has(week))) receive(joinRosterWeeks(main, weeks.map(week => weekDocs.get(week))));
      };
      const stopMain = watch<StoredRoster>('publicRosters', slug, data => {
        main = data;
        const weeks = data ? rosterWeeks(data) : [];
        for (const [week, stop] of weekStops) if (!weeks.includes(week)) { stop(); weekStops.delete(week); weekDocs.delete(week); }
        if (db && data) for (const week of weeks) {
          if (weekStops.has(week)) continue;
          weekStops.set(week, onSnapshot(doc(db, ROSTER_WEEKS, rosterWeekId(data.season!, slug, week)), snapshot => {
            weekDocs.set(week, snapshot.exists() ? snapshot.data() : null);
            emit();
          }, () => { weekDocs.set(week, null); emit(); }));
        }
        emit();
      }, fail);
      return () => { stopMain(); weekStops.forEach(stop => stop()); };
    });
    return () => stops.forEach(stop => stop());
  }, [key]);
  return states;
}
function liveOk(value: unknown, slug: LeagueSlug): value is LeagueLiveSnapshot {
  if (!value || typeof value !== 'object') return false;
  const doc = value as LeagueLiveSnapshot;
  return doc.schemaVersion === 1 && doc.slug === slug && typeof doc.week === 'number' && typeof doc.updatedAt === 'string'
    && !!doc.games && typeof doc.games === 'object' && !!doc.series && typeof doc.series === 'object';
}

type LiveState = State<LeagueLiveSnapshot | null>;
/** One app-wide subscription per league, shared by every page, so navigating never starts from empty. */
const liveCache: Partial<Record<LeagueSlug, LiveState>> = {};
const liveListeners = new Set<() => void>();
const liveStarted = new Set<LeagueSlug>();

function publishLive(slug: LeagueSlug, state: LiveState) {
  liveCache[slug] = state;
  liveListeners.forEach(listener => listener());
}

/** Start listening to one league's live document. A failed listener retries, keeping the last good copy. */
function startLive(slug: LeagueSlug) {
  if (liveStarted.has(slug)) return;
  liveStarted.add(slug);
  liveCache[slug] ??= empty();
  const receive = (value: unknown) => publishLive(slug, { data: liveOk(value, slug) ? value : null, loading: false, error: false });
  if (db) {
    let attempt = 0;
    const listen = () => onSnapshot(doc(db, 'publicLive', slug), snapshot => {
      attempt = 0;
      receive(snapshot.exists() ? snapshot.data() : null);
    }, () => {
      const kept = liveCache[slug]?.data ?? null;
      publishLive(slug, { data: kept, loading: false, error: !kept });
      window.setTimeout(listen, Math.min(30_000, 1_000 * 2 ** attempt++));
    });
    listen();
    return;
  }
  if (import.meta.env.DEV) readLocal().then(data => receive(data.live?.[slug] ?? null)).catch(() => receive(null));
  else receive(null);
}

/** Begin loading live score history for every league as soon as the site opens. */
export function preloadLive() {
  LEAGUES.forEach(({ slug }) => startLive(slug));
}

/** Live score history. A missing or denied document is absent, so matchday still renders. */
export function useLive(slugs: LeagueSlug[]) {
  const key = slugs.join(',');
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const listener = () => setVersion(value => value + 1);
    liveListeners.add(listener);
    (key.split(',').filter(Boolean) as LeagueSlug[]).forEach(startLive);
    return () => { liveListeners.delete(listener); };
  }, [key]);
  return useMemo(() => Object.fromEntries((key.split(',').filter(Boolean) as LeagueSlug[]).map(slug => [slug, liveCache[slug] ?? empty()])) as Partial<Record<LeagueSlug, LiveState>>, [key, version]);
}

/** Score history kept for one season week. Absent for weeks that were never recorded. */
export function useLiveWeek(slugs: LeagueSlug[], season: number | null, week: number | null) {
  const key = season == null || week == null ? '' : `${season}:${slugs.join(',')}`;
  const [states, setStates] = useState<Partial<Record<LeagueSlug, State<LeagueLiveSnapshot | null>>>>({});
  useEffect(() => {
    const selected = (key.split(':')[1] ?? '').split(',').filter(Boolean) as LeagueSlug[];
    const stops = selected.map(slug => {
      setStates(previous => ({ ...previous, [slug]: empty() }));
      const receive = (value: unknown) => {
        const live = liveOk(value, slug) ? value : null;
        setStates(previous => ({ ...previous, [slug]: { data: live && live.season === season && live.week === week ? live : null, loading: false, error: false } }));
      };
      if (db && season != null && week != null) return onSnapshot(doc(db, 'publicLiveWeeks', `${season}-${slug}-${week}`), snapshot => receive(snapshot.exists() ? snapshot.data() : null), () => receive(null));
      receive(null);
      return () => {};
    });
    return () => stops.forEach(stop => stop());
  }, [key, season, week]);
  return states;
}

export const localPreview = import.meta.env.DEV && !firebaseApp;

/** Saved seasons in `publicHistory/{year}`. A missing year is left out. The current snapshots stay the source for the season in progress. */
export function usePublicHistory(seasons: number[]) {
  const key = [...new Set(seasons)].sort((a, b) => a - b).join(',');
  const [docs, setDocs] = useState<SavedHistory[]>([]);
  useEffect(() => {
    const years = key.split(',').filter(Boolean).map(Number);
    if (!years.length) { setDocs([]); return; }
    const found = new Map<number, SavedHistory | null>();
    const publish = () => setDocs([...found.values()].filter((item): item is SavedHistory => !!item).sort((a, b) => a.season - b.season));
    if (!db) { setDocs([]); return; }
    const stops = years.map(season => onSnapshot(doc(db, 'publicHistory', String(season)), snapshot => {
      const value = snapshot.exists() ? snapshot.data() : null;
      found.set(season, isSavedHistory(value, season) ? value : null);
      publish();
    }, () => { found.set(season, null); publish(); }));
    return () => stops.forEach(stop => stop());
  }, [key]);
  return docs;
}
