import type { LeagueRosterSnapshot, RosteredPlayer, WeekLineup } from './types';

/** Each week's stat lines and lineups have their own document, so the roster stays the same size all season. */
export const ROSTER_WEEKS = 'publicRosterWeeks';
export type WeekStatRow = NonNullable<RosteredPlayer['weeklyStats']>[number] & { id: string };
export interface RosterWeek { schemaVersion: 1; slug: string; season: number; week: number; stats: WeekStatRow[]; lineups: WeekLineup[] }
export type StoredRoster = LeagueRosterSnapshot & { weeks?: number[]; season?: number };

export const rosterWeekId = (season: number, slug: string, week: number) => `${season}-${slug}-${week}`;

/** The weeks a roster document needs, or none when it was written with its history inside. */
export function rosterWeeks(main: StoredRoster): number[] {
  return Array.isArray(main.weeks) && typeof main.season === 'number'
    ? main.weeks.filter(week => Number.isInteger(week) && week > 0 && week <= 18)
    : [];
}

function weekOk(value: unknown): value is RosterWeek {
  if (!value || typeof value !== 'object') return false;
  const doc = value as RosterWeek;
  return Number.isInteger(doc.week) && Array.isArray(doc.stats) && Array.isArray(doc.lineups);
}

/** The roster in the shape every page reads: weeklyStats on each player and weeklyLineups, in week order. */
export function joinRosterWeeks(main: StoredRoster, docs: unknown[]): LeagueRosterSnapshot {
  if (!Array.isArray(main.weeks)) return main;
  const { weeks: _weeks, ...rest } = main;
  const ordered = docs.filter(weekOk).sort((a, b) => a.week - b.week);
  const stats = new Map<string, NonNullable<RosteredPlayer['weeklyStats']>>();
  const lineups: WeekLineup[] = [];
  for (const doc of ordered) {
    for (const row of doc.stats) {
      if (!row || typeof row !== 'object') continue;
      const { id, ...line } = row;
      const key = String(id);
      stats.set(key, [...stats.get(key) ?? [], line]);
    }
    lineups.push(...doc.lineups.filter(row => row && typeof row === 'object'));
  }
  return {
    ...rest,
    players: main.players.map(player => ({ ...player, weeklyStats: stats.get(String(player.id)) ?? [] })),
    weeklyLineups: lineups,
  };
}
