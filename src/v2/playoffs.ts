import { managerFor } from '../reference.ts';
import type { LeagueSummary } from '../types.ts';
import { REGULAR_SEASON_WEEKS, tableRank } from './tableBands.ts';

type Status = 'live' | 'final' | 'pending';
type WeeklyMatchup = NonNullable<LeagueSummary['weeklyMatchups']>[number];
export interface PlayoffSeed { seed: number; teamId: string; manager: string }
export interface PlayoffGame { a: PlayoffSeed[]; b: PlayoffSeed[]; aScore: number | null; bScore: number | null; aProjected: number | null; bProjected: number | null; status: Status | null; winner: PlayoffSeed | null; matchId: string | null }
export interface PlayoffRound { name: string; week: number; games: PlayoffGame[] }

const QUARTERS: [number, number][] = [[1, 8], [4, 5], [2, 7], [3, 6]];
const ROUND_NAMES = ['Quarterfinals', 'Semifinals', 'Superbowl'];

/** The top-8 bracket: 1v8 and 4v5 meet in one semifinal, 2v7 and 3v6 in the other. */
export function playoffBracket(data: LeagueSummary): PlayoffRound[] {
  const seeds = new Map<number, PlayoffSeed>();
  for (const team of data.teams) {
    const seed = tableRank(team);
    if (seed && seed <= 8) seeds.set(seed, { seed, teamId: team.id, manager: managerFor(data.slug, team.id)?.manager ?? team.name });
  }
  const games = (data.weeklyMatchups ?? []);
  const play = (week: number, a: PlayoffSeed[], b: PlayoffSeed[]): PlayoffGame => {
    if (a.length !== 1 || b.length !== 1) return { a, b, aScore: null, bScore: null, aProjected: null, bProjected: null, status: null, winner: null, matchId: null };
    const game = games.find(item => item.week === week && [item.homeTeamId, item.awayTeamId].includes(a[0].teamId) && [item.homeTeamId, item.awayTeamId].includes(b[0].teamId));
    if (!game) return { a, b, aScore: null, bScore: null, aProjected: null, bProjected: null, status: null, winner: null, matchId: null };
    const aHome = game.homeTeamId === a[0].teamId;
    const aScore = aHome ? game.homeScore : game.awayScore;
    const bScore = aHome ? game.awayScore : game.homeScore;
    const board = (data.matchups ?? []).find(item => item.homeTeamId === game.homeTeamId && item.awayTeamId === game.awayTeamId && data.week === week);
    const homeProjected = board?.homeProjected ?? game.homeProjected ?? null;
    const awayProjected = board?.awayProjected ?? game.awayProjected ?? null;
    const aProjected = aHome ? homeProjected : awayProjected;
    const bProjected = aHome ? awayProjected : homeProjected;
    const winner = game.status === 'final' && aScore != null && bScore != null && aScore !== bScore ? (aScore > bScore ? a[0] : b[0]) : null;
    return { a, b, aScore, bScore, aProjected, bProjected, status: game.status, winner, matchId: game.id };
  };
  const side = (game: PlayoffGame) => game.winner ? [game.winner] : [...game.a, ...game.b];
  const week = REGULAR_SEASON_WEEKS + 1;
  const quarters = QUARTERS.map(([x, y]) => play(week, seeds.has(x) ? [seeds.get(x)!] : [], seeds.has(y) ? [seeds.get(y)!] : []));
  const semis = [play(week + 1, side(quarters[0]), side(quarters[1])), play(week + 1, side(quarters[2]), side(quarters[3]))];
  const final = [play(week + 2, side(semis[0]), side(semis[1]))];
  return [quarters, semis, final].map((round, index) => ({ name: ROUND_NAMES[index], week: week + index, games: round }));
}

/** Seeds are fixed once every regular-season week is final. Before that the bracket is only a projection. */
export const playoffsSet = (data: LeagueSummary) => (data.completedWeeks ?? 0) >= REGULAR_SEASON_WEEKS;

/** The bracket round a league game belongs to. Null for a consolation game, whose teams are out of the Superbowl. */
export function playoffRoundName(data: LeagueSummary, matchup: Pick<WeeklyMatchup, 'week' | 'homeTeamId' | 'awayTeamId'>, bracket = playoffBracket(data)): string | null {
  const round = bracket.find(item => item.week === matchup.week);
  const on = (side: PlayoffSeed[], id: string | null) => side.some(seed => seed.teamId === id);
  const found = round?.games.some(({ a, b }) => (on(a, matchup.homeTeamId) && on(b, matchup.awayTeamId)) || (on(b, matchup.homeTeamId) && on(a, matchup.awayTeamId)));
  return found ? round!.name : null;
}

/** The round being played now (or next), and who the team could meet after it. */
export function playoffNext(data: LeagueSummary, teamId: string) {
  const rounds = playoffBracket(data);
  const current = rounds.find(round => round.week >= data.week) ?? rounds.at(-1)!;
  const index = rounds.indexOf(current);
  const gameIndex = current.games.findIndex(game => [...game.a, ...game.b].some(seed => seed.teamId === teamId));
  if (gameIndex < 0) return null;
  const game = current.games[gameIndex];
  if (game.winner && game.winner.teamId !== teamId) return null;
  const next = rounds[index + 1];
  const sibling = next ? current.games[gameIndex ^ 1] : null;
  const rivals = sibling ? (sibling.winner ? [sibling.winner] : [...sibling.a, ...sibling.b]) : [];
  return { round: current, next, rivals, live: game.status === 'live' };
}
