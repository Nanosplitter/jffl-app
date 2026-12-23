import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { SummaryMap } from '../src/competitions.ts';
import { describeCard } from '../src/history/askCards.ts';
import { createContext, runDataTool } from '../src/history/askTools.ts';
import { finalsNote } from '../src/finalsRematch.ts';
import { buildLiveSeason, finishedGames } from '../src/history/liveSeason.ts';
import { parseArchive, type ArchiveFile } from '../src/history/stats.ts';
import { managerFor } from '../src/reference.ts';

const read = <T>(path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
const history = parseArchive(read<ArchiveFile>('../src/history/archive.json'));

/** Week 16: seeds 8, 4, 7, and 3 won their quarterfinals, and ESPN also lists games between the losers. */
function semifinalWeek(quarterfinals: [number, number, number, number][] = [[1, 8, 78, 111], [4, 5, 120, 95], [3, 6, 129, 83], [2, 7, 74, 132]]) {
  const summaries = read<SummaryMap>('./fixtures/week3-summaries.json');
  const league = summaries.premier!;
  const seeds = [...league.teams].sort((a, b) => a.rank! - b.rank!);
  seeds.forEach((team, index) => { team.regularSeasonRank = index + 1; });
  const id = (seed: number) => seeds[seed - 1].id;
  const name = (seed: number) => managerFor('premier', id(seed))!.manager;
  const game = (week: number, index: number, home: number, away: number, homeScore: number, awayScore: number) =>
    ({ id: `${week}-${index}`, week, homeTeamId: id(home), awayTeamId: id(away), homeScore, awayScore, homeProjected: 100, awayProjected: 90, status: week === 15 ? 'final' as const : 'live' as const });
  league.week = 16;
  league.completedWeeks = 14;
  league.matchups = [];
  league.weeklyMatchups = [
    ...quarterfinals.map(([home, away, a, b], index) => game(15, index, home, away, a, b)), game(15, 9, 9, 10, 85, 65),
    game(16, 1, 4, 8, 0, 0), game(16, 2, 3, 7, 0, 0), game(16, 3, 1, 2, 0, 0), game(16, 4, 5, 6, 0, 0), game(16, 5, 9, 10, 0, 0),
  ];
  return { summaries, name, id, ctx: createContext({ ...history, live: buildLiveSeason(summaries) }) };
}

const run = (ctx: ReturnType<typeof createContext>, name: string, args: Record<string, unknown>) => {
  const result = runDataTool(ctx, name, args);
  assert.ok(result.ok, JSON.stringify(result));
  return result;
};

test('the playoffs tool pairs the real semifinals and lists who is out', () => {
  const { ctx, name } = semifinalWeek();
  const data = run(ctx, 'playoffs', { league: 'Premier' });
  const semis = data.rows.filter(row => row.round === 'Semifinals').map(row => [row.teamA, row.teamB, row.status]);
  assert.deepEqual(semis, [[name(8), name(4), 'live'], [name(7), name(3), 'live']]);
  const league = (data.summary!.leagues as Record<string, { stillAlive: string[]; eliminated: string[]; champion: string | null }>).Premier;
  assert.deepEqual([...league.stillAlive].sort(), [3, 4, 7, 8].map(name).sort());
  assert.deepEqual([...league.eliminated].sort(), [1, 2, 5, 6].map(name).sort());
  assert.equal(league.champion, null);
  const final = data.rows.find(row => row.round === 'Superbowl')!;
  assert.deepEqual([final.teamA, final.teamB, final.status], [`Winner of ${name(8)} vs ${name(4)}`, `Winner of ${name(7)} vs ${name(3)}`, 'scheduled']);
  const [first] = data.rows.filter(row => row.round === 'Semifinals');
  assert.ok((first.winChanceA as number) < (first.winChanceB as number), 'seed 8 is the away side with the lower projection');
});

test('the schedule separates bracket games from consolation games', () => {
  const { ctx, name } = semifinalWeek();
  const rounds = (manager: string) => run(ctx, 'schedule', { manager, type: 'Season', fromWeek: 15, toWeek: 16 }).rows.map(row => row.round);
  assert.deepEqual(rounds(name(8)), ['Superbowl Quarterfinals', 'Superbowl Semifinals']);
  assert.deepEqual(rounds(name(1)), ['Superbowl Quarterfinals', 'Consolation']);
  assert.deepEqual(rounds(name(9)), ['Consolation', 'Consolation']);
});

test('a level quarterfinal keeps both teams in the bracket instead of guessing', () => {
  const { ctx, name } = semifinalWeek([[1, 8, 100, 100], [4, 5, 120, 95], [3, 6, 129, 83], [2, 7, 74, 132]]);
  const league = (run(ctx, 'playoffs', { league: 'premier' }).summary!.leagues as Record<string, { stillAlive: string[] }>).Premier;
  assert.ok(league.stillAlive.includes(name(1)) && league.stillAlive.includes(name(8)));
  assert.equal(run(ctx, 'schedule', { manager: name(8), type: 'Season', fromWeek: 16, toWeek: 16 }).rows[0].round, 'Superbowl Semifinals');
});

test('a matchup card names its playoff round', () => {
  const { summaries, id } = semifinalWeek();
  const facts = (seed: number) => describeCard(summaries, { kind: 'matchup', league: 'premier', week: 16, teamId: id(seed) })!.facts;
  assert.match(facts(8), /week 16 Semifinals:/);
  assert.match(facts(1), /week 16 Consolation:/);
});

test('there is no bracket until week 14 is final', () => {
  const live = buildLiveSeason(read<SummaryMap>('./fixtures/week3-summaries.json'));
  const result = runDataTool(createContext({ ...history, live }), 'playoffs', {});
  assert.equal(result.ok, false);
  assert.match((result as { error: string }).error, /after week 14/);
});

test('finished playoff games count in head-to-head and game search, and consolation games do not', () => {
  const { summaries, ctx, name } = semifinalWeek();
  const superBowl = (a: string, b: string, context: typeof ctx) => (run(context, 'head_to_head', { a, b }).summary as { superBowl: { meetings: number } }).superBowl.meetings;
  const before = createContext(history);
  assert.equal(superBowl(name(8), name(1), ctx), superBowl(name(8), name(1), before) + 1);
  assert.equal(superBowl(name(8), name(4), ctx), superBowl(name(8), name(4), before), 'a live semifinal is not a result yet');
  assert.equal(superBowl(name(9), name(10), ctx), superBowl(name(9), name(10), before), 'a consolation game never counts');
  const rows = run(ctx, 'query_games', { filters: [{ field: 'season', op: 'eq', value: 2026 }, { field: 'type', op: 'eq', value: 'Superbowl' }], select: ['round', 'status', 'team'], limit: 60 }).rows;
  assert.deepEqual([rows.filter(row => row.round === '1' && row.status === 'final').length, rows.filter(row => row.round === '2' && row.status === 'live').length, rows.length], [8, 4, 12]);
  const live = buildLiveSeason(summaries)!;
  assert.equal(finishedGames(live).filter(game => game.type === 'Season').every(game => game.week! <= 14), true);
  const wins = (text: string) => text.match(/\d+/g)!.slice(0, 2).reduce((sum, value) => sum + Number(value), 0);
  assert.equal(wins(finalsNote(name(8), name(1), 'latest', finishedGames(live).filter(game => game.type === 'Superbowl'))!.text), wins(finalsNote(name(8), name(1))!.text) + 1);
});

test('the Superbowl is stored as the final', () => {
  const { summaries, id, name } = semifinalWeek();
  const league = summaries.premier!;
  league.week = 17;
  for (const game of league.weeklyMatchups!) if (game.week === 16) Object.assign(game, { status: 'final', homeScore: 100, awayScore: 90 });
  league.weeklyMatchups!.push({ ...league.weeklyMatchups![0], id: '17-1', week: 17, homeTeamId: id(4), awayTeamId: id(3), homeScore: 120, awayScore: 110, status: 'final' });
  const final = buildLiveSeason(summaries)!.games.filter(game => game.type === 'Superbowl' && game.round === '3-Final');
  assert.deepEqual(final.map(game => [game.teamA, game.teamB, game.scoreA, game.scoreB]), [[name(4), name(3), 120, 110]]);
});
