import assert from 'node:assert/strict';
import test from 'node:test';
import { playoffBracket, playoffNext } from '../src/v2/playoffs.ts';
import type { LeagueSummary } from '../src/types.ts';

const teams = Array.from({ length: 10 }, (_, index) => ({ id: String(index + 1), name: `Team ${index + 1}`, rank: index + 1, regularSeasonRank: index + 1 }));
const game = (id: string, home: string, away: string, homeScore: number, awayScore: number, status: 'live' | 'final') =>
  ({ id, week: 15, homeTeamId: home, awayTeamId: away, homeScore, awayScore, homeProjected: null, awayProjected: null, status });
const league = (status: 'live' | 'final') => ({
  slug: 'premier', week: 15, teams,
  weeklyMatchups: [game('a', '1', '8', 90, 100, status), game('b', '4', '5', 80, 70, status), game('c', '2', '7', 60, 50, status), game('d', '3', '6', 75, 74, status)],
}) as unknown as LeagueSummary;

test('quarterfinals pair 1v8, 4v5, 2v7, 3v6 and feed the semifinals', () => {
  const live = playoffBracket(league('live'));
  assert.deepEqual(live[0].games.map(item => [item.a[0].seed, item.b[0].seed]), [[1, 8], [4, 5], [2, 7], [3, 6]]);
  assert.equal(live[0].games[0].winner, null);
  assert.deepEqual(live[1].games[0].a.map(seed => seed.seed).concat(live[1].games[0].b.map(seed => seed.seed)), [1, 8, 4, 5]);
  const done = playoffBracket(league('final'));
  assert.deepEqual([done[1].games[0].a[0].seed, done[1].games[0].b[0].seed], [8, 4]);
});

test('the next possible opponents come from the other quarterfinal', () => {
  const next = playoffNext(league('live'), '1');
  assert.deepEqual(next?.rivals.map(seed => seed.seed), [4, 5]);
  assert.equal(playoffNext(league('final'), '1'), null);
});
