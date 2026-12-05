import type { FreeAgent, LeagueSlug, RosteredPlayer } from './types';

export interface AvailableSpot { slug: LeagueSlug; status: FreeAgent['status'] }
export interface AvailableRow { player: FreeAgent; spots: AvailableSpot[] }

/** One row for each unrostered player, with every selected league where they can be picked up. */
export function availableRows(lists: readonly { slug: LeagueSlug; players: readonly FreeAgent[] | null | undefined }[]): AvailableRow[] {
  const rows = new Map<string, AvailableRow>();
  for (const { slug, players } of lists) {
    for (const player of players ?? []) {
      const row = rows.get(player.id);
      if (row) {
        row.spots.push({ slug, status: player.status });
        if (row.player.seasonPoints == null && player.seasonPoints != null) row.player = player;
      } else rows.set(player.id, { player, spots: [{ slug, status: player.status }] });
    }
  }
  return [...rows.values()];
}

export type PlayerSort = 'season' | 'average' | 'projected';

/** Highest first. A missing number sorts last and never counts as zero. */
export function comparePlayers(sort: PlayerSort) {
  const key = sort === 'average' ? 'averagePoints' : sort === 'projected' ? 'projectedPoints' : 'seasonPoints';
  return (a: Pick<FreeAgent, 'name' | 'seasonPoints' | 'averagePoints' | 'projectedPoints'>, b: typeof a) =>
    (b[key] ?? -Infinity) - (a[key] ?? -Infinity) || a.name.localeCompare(b.name);
}

export type UpgradeBasis = 'projected' | 'average';
export interface Upgrade { player: RosteredPlayer; options: FreeAgent[]; gain: number; basis: UpgradeBasis }

/** Someone who cannot play soon is not offered. */
const UNAVAILABLE = new Set(['OUT', 'INJURY_RESERVE', 'SUSPENSION']);

/** Smallest gain worth suggesting, in projected points or points per game. */
export const UPGRADE_MARGIN = 1;
/** A pickup for a starter may average this much less per game and still be offered for one good week. */
export const AVERAGE_SLACK = 2;

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Free agents at the same position who would help this roster.
 * A starter is compared on this week's projection, and a pickup who usually scores far less per game is skipped.
 * A bench player is compared on points per game, since the bench is for the weeks ahead.
 * Injured reserve is left out. A free agent who is out, on injured reserve, or suspended is not offered.
 */
export function rosterUpgrades(roster: readonly RosteredPlayer[], freeAgents: readonly FreeAgent[] | null | undefined, perPlayer = 2): Upgrade[] {
  if (!freeAgents?.length) return [];
  const upgrades: Upgrade[] = [];
  for (const player of roster) {
    if (player.group === 'ir') continue;
    const basis: UpgradeBasis = player.group === 'starter' ? 'projected' : 'average';
    const mine = basis === 'projected' ? player.projectedPoints : player.averagePoints;
    if (mine == null) continue;
    const value = (agent: FreeAgent) => basis === 'projected' ? agent.projectedPoints : agent.averagePoints;
    const options = freeAgents
      .filter(agent => {
        const theirs = value(agent);
        if (agent.position !== player.position || UNAVAILABLE.has(agent.injuryStatus ?? '') || theirs == null || theirs < mine + UPGRADE_MARGIN) return false;
        return basis === 'average' || player.averagePoints == null || agent.averagePoints == null || agent.averagePoints >= player.averagePoints - AVERAGE_SLACK;
      })
      .sort(comparePlayers(basis))
      .slice(0, perPlayer);
    if (options.length) upgrades.push({ player, options, basis, gain: round(value(options[0])! - mine) });
  }
  return upgrades.sort((a, b) => (a.basis === b.basis ? 0 : a.basis === 'projected' ? -1 : 1) || b.gain - a.gain || a.player.name.localeCompare(b.player.name));
}

export interface LineupSwap { starter: RosteredPlayer; bench: RosteredPlayer; gain: number }

/** A player whose game has started is locked in or out of the lineup. */
function locked(player: RosteredPlayer, now: number) {
  if (player.weekPoints != null) return true;
  const kickoff = player.kickoff ? Date.parse(player.kickoff) : NaN;
  return Number.isFinite(kickoff) && kickoff <= now;
}

/**
 * Bench players projected to outscore a starter whose lineup spot they can fill.
 * Each bench player is suggested once, biggest gain first. Locked games, injured reserve,
 * and bench players who are out or suspended are left out.
 */
export function lineupSwaps(roster: readonly RosteredPlayer[], now: number): LineupSwap[] {
  const starters = roster.filter(player => player.group === 'starter' && player.projectedPoints != null && !locked(player, now));
  const bench = roster.filter(player => player.group === 'bench' && player.projectedPoints != null && !locked(player, now) && !UNAVAILABLE.has(player.injuryStatus ?? ''));
  const pairs: LineupSwap[] = [];
  for (const starter of starters) {
    for (const reserve of bench) {
      if (!reserve.eligibleSlots.includes(starter.slot)) continue;
      const gain = reserve.projectedPoints! - starter.projectedPoints!;
      if (gain >= UPGRADE_MARGIN) pairs.push({ starter, bench: reserve, gain: round(gain) });
    }
  }
  pairs.sort((a, b) => b.gain - a.gain || a.starter.name.localeCompare(b.starter.name));
  const usedStarters = new Set<string>();
  const usedBench = new Set<string>();
  return pairs.filter(pair => {
    if (usedStarters.has(pair.starter.id) || usedBench.has(pair.bench.id)) return false;
    usedStarters.add(pair.starter.id);
    usedBench.add(pair.bench.id);
    return true;
  });
}

export type AvailableColumn = 'name' | 'status' | 'week' | 'projected' | 'season' | 'average' | 'owned';
export type SortDirection = 'asc' | 'desc';
export interface ColumnSort { column: AvailableColumn; direction: SortDirection }

/** Projection for this week, highest first. */
export const DEFAULT_AVAILABLE_SORT: ColumnSort = { column: 'projected', direction: 'desc' };

/** The first click sorts the way people usually read a column: names A to Z, numbers high to low. */
export function firstDirection(column: AvailableColumn): SortDirection {
  return column === 'name' || column === 'status' ? 'asc' : 'desc';
}

/** First click, then the reverse, then no sort. */
export function nextSort(current: ColumnSort | null, column: AvailableColumn): ColumnSort | null {
  const first = firstDirection(column);
  if (!current || current.column !== column) return { column, direction: first };
  if (current.direction === first) return { column, direction: first === 'asc' ? 'desc' : 'asc' };
  return null;
}

function columnValue(row: AvailableRow, column: AvailableColumn): number | string | null {
  const player = row.player;
  switch (column) {
    case 'name': return player.name;
    case 'status': return row.spots.some(spot => spot.status === 'free') ? 'Free agent' : 'Waivers';
    case 'week': return player.weekPoints;
    case 'projected': return player.projectedPoints;
    case 'season': return player.seasonPoints;
    case 'average': return player.averagePoints;
    case 'owned': return player.percentOwned;
  }
}

/** Sorted copy. A missing value stays at the bottom either way; no sort keeps the given order. */
export function sortAvailable(rows: readonly AvailableRow[], sort: ColumnSort | null): AvailableRow[] {
  if (!sort) return [...rows];
  const sign = sort.direction === 'asc' ? 1 : -1;
  return rows.map((row, index) => ({ row, index, value: columnValue(row, sort.column) }))
    .sort((a, b) => {
      if (a.value == null || b.value == null) return a.value == null && b.value == null ? a.index - b.index : a.value == null ? 1 : -1;
      const diff = typeof a.value === 'string' ? a.value.localeCompare(String(b.value)) : a.value - (b.value as number);
      return diff * sign || a.row.player.name.localeCompare(b.row.player.name);
    })
    .map(item => item.row);
}
