import assert from 'node:assert/strict';
import test from 'node:test';
import { joinRosterWeeks, rosterWeeks, type StoredRoster } from '../src/rosterWeeks.ts';

const base = { schemaVersion: 1, slug: 'premier', season: 2026, week: 2, updatedAt: 't', lastAttemptAt: 't', refreshStatus: 'ok' } as const;
const player = { id: '9', teamId: '1', name: 'Pat' } as unknown as StoredRoster['players'][number];

test('a roster with its history inside is read as it is', () => {
  const roster = { ...base, players: [{ ...player, weeklyStats: [{ week: 1, stats: {} }] }], weeklyLineups: [] } as unknown as StoredRoster;
  assert.deepEqual(rosterWeeks(roster), []);
  assert.equal(joinRosterWeeks(roster, []), roster);
});

test('week documents join back in week order, whatever order they arrive in', () => {
  const main = { ...base, weeks: [1, 2], players: [player] } as unknown as StoredRoster;
  const joined = joinRosterWeeks(main, [
    { week: 2, stats: [{ id: '9', week: 2, points: 3, stats: {} }], lineups: [{ week: 2, teamId: '1', players: [] }] },
    null,
    { week: 1, stats: [{ id: '9', week: 1, points: 10, stats: { 'Pass TD': 1 } }, { id: '4', week: 1, points: 2, stats: {} }], lineups: [{ week: 1, teamId: '1', players: [] }] },
  ]);
  assert.deepEqual(joined.players[0].weeklyStats, [{ week: 1, points: 10, stats: { 'Pass TD': 1 } }, { week: 2, points: 3, stats: {} }]);
  assert.deepEqual(joined.weeklyLineups!.map(row => row.week), [1, 2]);
  assert.equal('weeks' in joined, false);
});
