import assert from 'node:assert/strict';
import test from 'node:test';
import { allPlayRecords, bandFor, bandLabel, combinedTable, nextSort, sortTable, STANDINGS_SORT, trophyPath } from '../src/v2/tableBands.ts';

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

const allPlayBoard = () => {
  const league = (slug: string, games: [number, string, number, number][]) => ({
    slug, teams: [{ id: '1' }, { id: '2' }],
    weeklyMatchups: games.map(([week, status, homeScore, awayScore]) => ({ id: `${week}`, week, status, homeTeamId: '1', awayTeamId: '2', homeScore, awayScore })),
  });
  return {
    premier: league('premier', [[1, 'final', 120, 80], [2, 'final', 90, 70], [15, 'final', 200, 10]]),
    championship: league('championship', [[1, 'final', 100, 80], [2, 'final', 60, 50]]),
    'league-one': league('league-one', [[1, 'final', 60, 0], [2, 'live', 40, 30]]),
  };
};

test('all-play compares every team with every other team across the leagues', () => {
  const records = allPlayRecords(allPlayBoard() as never);
  assert.deepEqual(records.get('premier:1'), { wins: 5, losses: 0, ties: 0 });
  assert.deepEqual(records.get('premier:2'), { wins: 2, losses: 2, ties: 1 });
  assert.deepEqual(records.get('championship:2'), { wins: 2, losses: 2, ties: 1 });
  // A score of zero is still a score.
  assert.deepEqual(records.get('league-one:2'), { wins: 0, losses: 5, ties: 0 });
});

test('all-play waits for all three leagues', () => {
  const { premier, championship } = allPlayBoard();
  assert.equal(allPlayRecords({ premier, championship } as never).size, 0);
});

test('tables start in standings order and sort both ways', () => {
  const rows = [
    { manager: 'Reggie', points: 1375, allPlay: { wins: 247, losses: 152, ties: 7 } },
    { manager: 'brandi', points: null, allPlay: { wins: 268, losses: 133, ties: 5 } },
    { manager: 'Colin', points: 1458, allPlay: { wins: 283, losses: 120, ties: 3 } },
    { manager: 'Amy', points: 1375, allPlay: undefined },
  ];
  const order = (key: Parameters<typeof nextSort>[1], descending: boolean) => sortTable(rows, { key, descending }).map(row => row.manager).join(' ');
  assert.equal(sortTable(rows, STANDINGS_SORT).map(row => row.manager).join(' '), 'Reggie brandi Colin Amy');
  assert.equal(order('record', false), 'Amy Colin brandi Reggie');
  assert.equal(order('rank', false), 'Reggie brandi Colin Amy');
  assert.equal(order('team', false), 'Amy brandi Colin Reggie');
  assert.equal(order('allPlay', true), 'Colin brandi Reggie Amy');
  assert.equal(order('allPlay', false), 'Reggie brandi Colin Amy');
  // Equal points keep standings order, and a missing total stays last.
  assert.equal(order('points', true), 'Colin Reggie Amy brandi');
  assert.equal(order('points', false), 'Reggie Amy Colin brandi');
});

test('tapping a header flips it, and a new column starts best first', () => {
  assert.deepEqual(nextSort(STANDINGS_SORT, 'record'), { key: 'record', descending: false });
  assert.deepEqual(nextSort(STANDINGS_SORT, 'points'), { key: 'points', descending: true });
  assert.deepEqual(nextSort(STANDINGS_SORT, 'team'), { key: 'team', descending: false });
});

test('a league table counts all-play against that league only', () => {
  const { premier } = allPlayBoard();
  const records = allPlayRecords({ premier } as never, ['premier']);
  assert.equal(records.size, 2);
  assert.deepEqual(records.get('premier:1'), { wins: 2, losses: 0, ties: 0 });
  assert.deepEqual(records.get('premier:2'), { wins: 0, losses: 2, ties: 0 });
});
