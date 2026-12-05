import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chanceSwing, eventText, eventTone, importantGames, playLabel, matchEvents } from '../src/matchdayExtras.ts';
import { playerBoard } from '../src/matchday.ts';
import type { LiveEvent, LiveGame, RosteredPlayer } from '../src/types.ts';

const player = (id: string, extra: Partial<RosteredPlayer> = {}): RosteredPlayer => ({
  id, teamId: '1', name: `Player ${id}`, position: 'WR', proTeam: 'GB', slot: 'WR', group: 'starter', eligibleSlots: ['WR', 'RB/WR/TE'],
  injuryStatus: null, weekPoints: null, projectedPoints: 10, seasonPoints: null, averagePoints: null, weekStats: {}, seasonStats: {}, ...extra,
});

const event = (t: number, extra: Partial<LiveEvent> = {}): LiveEvent => ({
  t, teamId: '1', playerId: 'p', name: 'Josh Jacobs', position: 'RB', proTeam: 'GB', points: 6, parts: [{ label: 'Rushing TD', count: 1 }], ...extra,
});

test('big plays keep only the two sides and list the newest first', () => {
  const rows = matchEvents([
    { key: { slug: 'premier', teamId: '1' }, side: 'left', events: [event(1), event(3), event(2, { teamId: '9' })] },
    { key: { slug: 'premier', teamId: '2' }, side: 'right', events: [event(2, { teamId: '2' })] },
  ]);
  assert.deepEqual(rows.map(row => [row.t, row.side]), [[3, 'left'], [2, 'right'], [1, 'left']]);
});

test('big play text reads like a box score line', () => {
  assert.equal(eventText(event(1, { parts: [{ label: 'Rushing TD', count: 1 }, { label: 'rush yards', count: 45 }] })), 'Rushing TD · 45 rush yards');
  assert.equal(eventText(event(1, { parts: [{ label: 'Receiving TD', count: 2 }] })), '2 Receiving TDs');
  assert.equal(eventText(event(1, { parts: [], points: 7 })), 'Big gain');
  assert.equal(eventTone(event(1, { parts: [{ label: 'Interception thrown', count: 1 }], points: -2 })), 'turnover');
  assert.equal(eventTone(event(1, { parts: [{ label: 'Interception', count: 1 }] })), 'score');
  assert.equal(eventTone(event(1, { parts: [{ label: 'rec yards', count: 40 }] })), 'gain');
});

test('the swing pick is the open starter who moves the win chance most', () => {
  const now = Date.parse('2026-12-06T17:00:00Z');
  const games: Record<string, LiveGame> = { GB: { kickoff: '2026-12-06T18:00:00Z', state: 'pre', detail: '', progress: 0 }, NO: { kickoff: '2026-12-06T18:00:00Z', state: 'pre', detail: '', progress: 0 } };
  const history = (points: number[]) => points.map((value, index) => ({ week: index + 1, points: value, stats: {} }));
  const steady = player('steady', { proTeam: 'GB', position: 'K', projectedPoints: 8, weeklyStats: history([8, 8, 9, 7, 8]) });
  const wild = player('wild', { proTeam: 'GB', position: 'WR', projectedPoints: 14, weeklyStats: history([2, 30, 5, 28, 1]) });
  const other = player('other', { teamId: '2', proTeam: 'NO', projectedPoints: 20, weeklyStats: history([18, 22, 20, 19, 21]) });
  const left = [steady, wild];
  const rows = (starters: RosteredPlayer[]) => playerBoard(starters, games, now, 13).yet.flatMap(group => group.players);
  const swing = chanceSwing(
    { projected: 22, offset: 0, starters: left, rows: rows(left) },
    { projected: 20, offset: 0, starters: [other], rows: rows([other]) },
    games, now, 13,
  );
  assert.equal(swing?.name, 'Player wild');
  assert.equal(swing?.side, 'left');
  assert.ok(swing!.chanceAtHigh > swing!.chanceAtLow);
  assert.equal(chanceSwing({ projected: null, offset: 0, starters: left, rows: rows(left) }, { projected: 20, offset: 0, starters: [other], rows: [] }, games, now, 13), null);
});

test('important games rank by how far they move the win chance', () => {
  const now = Date.parse('2026-12-06T17:00:00Z');
  const pre = (opponent: string): LiveGame => ({ kickoff: '2026-12-06T18:00:00Z', state: 'pre', detail: '1:00pm SUN', progress: 0, opponent });
  const games: Record<string, LiveGame> = { GB: pre('NO'), NO: pre('GB'), KC: pre('DEN'), DEN: pre('KC') };
  const history = (points: number[]) => points.map((value, index) => ({ week: index + 1, points: value, stats: {} }));
  const wild = history([2, 30, 5, 28, 1]);
  const calm = history([8, 8, 9, 7, 8]);
  const left = [player('gb', { proTeam: 'GB', projectedPoints: 14, weeklyStats: wild }), player('kc', { proTeam: 'KC', position: 'K', projectedPoints: 8, weeklyStats: calm })];
  const right = [player('no', { teamId: '2', proTeam: 'NO', projectedPoints: 14, weeklyStats: wild }), player('den', { teamId: '2', proTeam: 'DEN', position: 'K', projectedPoints: 8, weeklyStats: calm })];
  const rows = (starters: RosteredPlayer[]) => playerBoard(starters, games, now, 13).yet.flatMap(group => group.players);
  const ranked = importantGames(
    { projected: 22, offset: 0, starters: left, rows: rows(left) },
    { projected: 22, offset: 0, starters: right, rows: rows(right) },
    games, now, 13,
  );
  assert.deepEqual(ranked.map(game => game.key), ['GB|NO', 'DEN|KC']);
  assert.deepEqual(ranked[0].left.map(row => row.player.id), ['gb']);
  assert.deepEqual(ranked[0].right.map(row => row.player.id), ['no']);
  assert.ok(ranked[0].chanceBest > 50 && ranked[0].chanceWorst < 50);
  assert.ok(ranked[0].chanceBest - ranked[0].chanceWorst > ranked[1].chanceBest - ranked[1].chanceWorst);
});

test('a big play reads as a few words', () => {
  const base = { parts: [], points: 1 } as const;
  assert.equal(playLabel({ ...base, kind: 'gain', role: 'receiver', yards: 38 }), '38-yd catch');
  assert.equal(playLabel({ ...base, kind: 'gain', role: 'rusher', yards: 41 }), '41-yd run');
  assert.equal(playLabel({ ...base, kind: 'td', role: 'passer', yards: 12 }), '12-yd TD pass');
  assert.equal(playLabel({ ...base, kind: 'td', role: 'receiver', yards: 0 }), 'TD catch');
  assert.equal(playLabel({ ...base, kind: 'turnover', role: 'passer', how: 'interception' }), 'Interception thrown');
  assert.equal(playLabel({ ...base, kind: 'turnover', role: 'defense', how: 'interception' }), 'Interception');
  assert.equal(playLabel({ ...base, kind: 'turnover', role: 'defense', how: 'fumble' }), 'Fumble recovery');
  assert.equal(playLabel({ ...base, kind: 'turnover', role: 'rusher', how: 'fumble' }), 'Fumble lost');
  assert.equal(playLabel({ ...base, kind: 'fg', role: 'kicker', yards: 52 }), '52-yd field goal');
  assert.equal(playLabel({ ...base, kind: 'td', role: 'patScorer' }), '2-pt conversion');
  assert.equal(playLabel({ ...base, text: 'Old event' }), 'Old event');
});
