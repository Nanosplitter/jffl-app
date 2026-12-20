import assert from 'node:assert/strict';
import test from 'node:test';
import { bandFor, bandLabel, combinedTable, trophyPath } from '../src/v2/tableBands.ts';

test('bands follow the promotion and drop lines', () => {
  assert.equal(bandFor('premier', 1), 'stay');
  assert.equal(bandFor('premier', 7), 'down');
  assert.equal(bandFor('championship', 4), 'up');
  assert.equal(bandFor('championship', 7), 'down');
  assert.equal(bandFor('league-one', 4), 'up');
  assert.equal(bandFor('league-one', 10), 'stay');
  assert.equal(bandLabel('league-one', 'up'), 'Up to Championship');
});

test('trophy paths are worded as conditions', () => {
  assert.equal(trophyPath('premier', 'down', true, false), 'Saved with Superbowl win');
  assert.equal(trophyPath('premier', 'stay', true, false), null);
  assert.equal(trophyPath('league-one', 'up', true, true), 'Premier with JFFL Cup win');
  assert.equal(trophyPath('championship', 'stay', false, false), null);
});

test('the combined table ranks all teams by wins, then losses, then points', () => {
  const team = (id: string, wins: number, losses: number, pointsFor: number) => ({ id, name: id, rank: 1, wins, losses, ties: 0, pointsFor, pointsAgainst: 0, rosterCount: 0 });
  const board = {
    premier: { teams: [team('a', 10, 4, 1000), team('b', 11, 3, 900)] },
    'league-one': { teams: [team('c', 11, 3, 950)] },
  } as never;
  assert.deepEqual(combinedTable(board).map(row => row.team.id), ['c', 'b', 'a']);
});
