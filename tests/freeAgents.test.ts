import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_AVAILABLE_SORT, availableRows, comparePlayers, lineupSwaps, nextSort, rosterUpgrades, sortAvailable } from '../src/freeAgents.ts';
import type { FreeAgent, RosteredPlayer } from '../src/types.ts';

const agent = (id: string, position: string, averagePoints: number | null, extra: Partial<FreeAgent> = {}): FreeAgent => ({
  id, name: `Agent ${id}`, position, proTeam: 'KC', eligibleSlots: [position], status: 'free', injuryStatus: null,
  weekPoints: null, projectedPoints: null, seasonPoints: averagePoints == null ? null : averagePoints * 10, averagePoints, percentOwned: null, ...extra,
});
const rostered = (id: string, position: string, averagePoints: number | null, group: RosteredPlayer['group'] = 'bench'): RosteredPlayer => ({
  id, teamId: '1', name: `Mine ${id}`, position, proTeam: 'DET', slot: group === 'ir' ? 'IR' : 'BE', group, eligibleSlots: [position],
  injuryStatus: null, weekPoints: null, projectedPoints: null, seasonPoints: null, averagePoints, weekStats: {}, seasonStats: {},
});

test('available rows join one player across leagues', () => {
  const rows = availableRows([
    { slug: 'premier', players: [agent('1', 'WR', 8)] },
    { slug: 'league-one', players: [agent('1', 'WR', 8, { status: 'waivers' }), agent('2', 'RB', 5)] },
    { slug: 'championship', players: undefined },
  ]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].spots, [{ slug: 'premier', status: 'free' }, { slug: 'league-one', status: 'waivers' }]);
});

test('missing numbers sort last instead of counting as zero', () => {
  const sorted = [agent('a', 'WR', null), agent('b', 'WR', -1), agent('c', 'WR', 4)].sort(comparePlayers('average'));
  assert.deepEqual(sorted.map(item => item.id), ['c', 'b', 'a']);
});

test('starters compare on this week projection and bench players on points per game', () => {
  const pool = [
    agent('w1', 'WR', 8, { projectedPoints: 14 }),
    agent('w2', 'WR', 2, { projectedPoints: 20 }),
    agent('w3', 'WR', 12, { projectedPoints: 3 }),
    agent('r1', 'RB', 15, { projectedPoints: 18 }),
    agent('hurt', 'RB', 20, { projectedPoints: 25, injuryStatus: 'INJURY_RESERVE' }),
  ];
  const starter = { ...rostered('wr', 'WR', 7, 'starter'), projectedPoints: 9 };
  const benchWr = { ...rostered('bwr', 'WR', 9), projectedPoints: 15 };
  const ir = { ...rostered('ir', 'RB', 1, 'ir'), projectedPoints: 0 };
  const result = rosterUpgrades([starter, benchWr, ir], pool);
  assert.deepEqual(result.map(item => [item.player.id, item.basis]), [['wr', 'projected'], ['bwr', 'average']]);
  assert.deepEqual(result[0].options.map(item => item.id), ['w1']);
  assert.equal(result[0].gain, 5);
  assert.deepEqual(result[1].options.map(item => item.id), ['w3']);
  assert.equal(result[1].gain, 3);
  assert.deepEqual(rosterUpgrades([starter], undefined), []);
});

test('lineup swaps start a better-projected bench player who fits the spot, once each', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  const later = '2026-12-06T18:00:00Z';
  const player = (id: string, group: RosteredPlayer['group'], slot: string, eligibleSlots: string[], projectedPoints: number, extra: Partial<RosteredPlayer> = {}): RosteredPlayer =>
    ({ ...rostered(id, eligibleSlots[0], 5, group), slot, eligibleSlots, projectedPoints, kickoff: later, ...extra });
  const roster = [
    player('flex', 'starter', 'RB/WR/TE', ['WR', 'RB/WR/TE'], 4),
    player('wr', 'starter', 'WR', ['WR', 'RB/WR/TE'], 6),
    player('qb', 'starter', 'QB', ['QB'], 10, { kickoff: '2026-12-05T01:00:00Z' }),
    player('b1', 'bench', 'BE', ['WR', 'RB/WR/TE'], 12),
    player('b2', 'bench', 'BE', ['RB', 'RB/WR/TE'], 9),
    player('bqb', 'bench', 'BE', ['QB'], 20),
    player('bout', 'bench', 'BE', ['WR', 'RB/WR/TE'], 30, { injuryStatus: 'OUT' }),
  ];
  const swaps = lineupSwaps(roster, now);
  assert.deepEqual(swaps.map(swap => [swap.starter.id, swap.bench.id, swap.gain]), [['flex', 'b1', 8]]);
});

test('available columns sort both ways, keep missing values last, then clear', () => {
  const rows = availableRows([{ slug: 'premier', players: [
    agent('a', 'WR', 5, { projectedPoints: 3 }),
    agent('b', 'WR', 9, { projectedPoints: null }),
    agent('c', 'WR', 7, { projectedPoints: 11 }),
  ] }]);
  assert.deepEqual(sortAvailable(rows, DEFAULT_AVAILABLE_SORT).map(row => row.player.id), ['c', 'a', 'b']);
  assert.deepEqual(sortAvailable(rows, { column: 'projected', direction: 'asc' }).map(row => row.player.id), ['a', 'c', 'b']);
  assert.deepEqual(sortAvailable(rows, null).map(row => row.player.id), ['a', 'b', 'c']);
  assert.deepEqual(sortAvailable(rows, { column: 'name', direction: 'desc' }).map(row => row.player.id), ['c', 'b', 'a']);
  const first = nextSort(null, 'season');
  assert.deepEqual(first, { column: 'season', direction: 'desc' });
  assert.deepEqual(nextSort(first, 'season'), { column: 'season', direction: 'asc' });
  assert.equal(nextSort({ column: 'season', direction: 'asc' }, 'season'), null);
  assert.deepEqual(nextSort(first, 'name'), { column: 'name', direction: 'asc' });
});
