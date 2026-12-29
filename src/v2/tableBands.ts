import { buildCup, DEMOTION_RANK, PLAYOFF_RANK, PROMOTION_RANK, type SummaryMap } from '../competitions.ts';
import { LEAGUES, type LeagueSlug, type LeagueSummary, type Team } from '../types.ts';

export const REGULAR_SEASON_WEEKS = 14;

export type Band = 'up' | 'stay' | 'down';

const LEAGUE_NAMES: Record<LeagueSlug, string> = { premier: 'Premier', championship: 'Championship', 'league-one': 'League One' };
const ABOVE: Partial<Record<LeagueSlug, LeagueSlug>> = { championship: 'premier', 'league-one': 'championship' };
const BELOW: Partial<Record<LeagueSlug, LeagueSlug>> = { premier: 'championship', championship: 'league-one' };

/** Rank used for bands: the final regular-season rank once the playoffs start. */
export const tableRank = (team: Pick<Team, 'rank' | 'regularSeasonRank'>) => team.regularSeasonRank ?? team.rank;

export function bandFor(slug: LeagueSlug, rank: number | null): Band {
  if (rank == null) return 'stay';
  if (slug !== 'premier' && rank <= PROMOTION_RANK) return 'up';
  if (slug !== 'league-one' && rank >= DEMOTION_RANK) return 'down';
  return 'stay';
}

export function bandLabel(slug: LeagueSlug, band: Band): string {
  if (band === 'up') return `Up to ${LEAGUE_NAMES[ABOVE[slug]!]}`;
  if (band === 'down') return `Down to ${LEAGUE_NAMES[BELOW[slug]!]}`;
  return `Stays in ${LEAGUE_NAMES[slug]}`;
}

/** Teams still alive in the Superbowl: top 8 after the regular season, and no playoff loss yet. */
export function superbowlAlive(data: LeagueSummary): Set<string> {
  const alive = new Set<string>();
  if (data.week <= REGULAR_SEASON_WEEKS) return alive;
  for (const team of data.teams) {
    const rank = tableRank(team);
    if (rank != null && rank <= PLAYOFF_RANK) alive.add(team.id);
  }
  for (const game of data.weeklyMatchups ?? []) {
    if (game.week <= REGULAR_SEASON_WEEKS || game.status !== 'final' || game.homeScore == null || game.awayScore == null) continue;
    if (!game.homeTeamId || !game.awayTeamId) continue;
    if (!alive.has(game.homeTeamId) || !alive.has(game.awayTeamId)) continue;
    if (game.homeScore > game.awayScore) alive.delete(game.awayTeamId);
    else if (game.awayScore > game.homeScore) alive.delete(game.homeTeamId);
  }
  return alive;
}

/** Keys ("slug:teamId") of managers who can still win the JFFL Cup. */
export function jfflCupAlive(board: SummaryMap): Set<string> {
  const cup = buildCup('jffl', board);
  if (cup.champion) return new Set([cup.champion.key]);
  const round = [...cup.rounds].reverse().find(item => item.matches.some(match => match.a.participant || match.b.participant));
  const alive = new Set<string>();
  for (const match of round?.matches ?? []) {
    for (const side of [match.a, match.b]) {
      const person = side.participant;
      if (!person) continue;
      if (match.status === 'final' && match.winner && match.winner.key !== person.key) continue;
      alive.add(person.key);
    }
  }
  return alive;
}

/** A possible outcome, worded as a condition so it never reads like a result. */
export function trophyPath(slug: LeagueSlug, band: Band, inSuperbowl: boolean, inJfflCup: boolean): string | null {
  if (inJfflCup && slug !== 'premier') return 'Premier with JFFL Cup win';
  if (inJfflCup && band === 'down') return 'Saved with JFFL Cup win';
  if (!inSuperbowl) return null;
  if (slug === 'premier') return band === 'down' ? 'Saved with Superbowl win' : null;
  return band === 'up' ? null : 'Up with Superbowl win';
}

/** All 30 teams as one league: wins, then fewer losses, then points. */
export function combinedTable(board: SummaryMap) {
  const rows = (Object.entries(board) as [LeagueSlug, LeagueSummary | undefined][]).flatMap(([slug, data]) => (data?.teams ?? []).map(team => ({ slug, team })));
  return rows.sort((a, b) => (b.team.wins ?? -1) - (a.team.wins ?? -1) || (a.team.losses ?? 99) - (b.team.losses ?? 99) || (b.team.pointsFor ?? 0) - (a.team.pointsFor ?? 0));
}

export interface AllPlayRecord { wins: number; losses: number; ties: number }

/**
 * Each team's record if it had played every other team in these leagues every week, keyed "slug:teamId".
 * Counts the regular season, like W–L. A week counts once every team has a final score, so nobody is a game ahead.
 */
export function allPlayRecords(board: SummaryMap, slugs: LeagueSlug[] = LEAGUES.map(league => league.slug)): Map<string, AllPlayRecord> {
  const records = new Map<string, AllPlayRecord>();
  const leagues = slugs.map(slug => board[slug]);
  if (!leagues.every((data): data is LeagueSummary => !!data)) return records;
  const teamCount = leagues.reduce((sum, data) => sum + data.teams.length, 0);
  for (let week = 1; week <= REGULAR_SEASON_WEEKS; week++) {
    const scores = new Map<string, number>();
    for (const data of leagues) for (const game of data.weeklyMatchups ?? []) {
      if (game.week !== week || game.status !== 'final') continue;
      if (game.homeTeamId && game.homeScore != null) scores.set(`${data.slug}:${game.homeTeamId}`, game.homeScore);
      if (game.awayTeamId && game.awayScore != null) scores.set(`${data.slug}:${game.awayTeamId}`, game.awayScore);
    }
    if (!teamCount || scores.size !== teamCount) continue;
    for (const [key, score] of scores) {
      const total = records.get(key) ?? { wins: 0, losses: 0, ties: 0 };
      for (const [other, otherScore] of scores) {
        if (other === key) continue;
        if (score > otherScore) total.wins++;
        else if (score < otherScore) total.losses++;
        else total.ties++;
      }
      records.set(key, total);
    }
  }
  return records;
}

export type SortKey = 'rank' | 'team' | 'record' | 'allPlay' | 'points';
export interface TableSort { key: SortKey; descending: boolean }
export const STANDINGS_SORT: TableSort = { key: 'record', descending: true };

/** Tapping the sorted column flips it. A new column starts with its best first, or A to Z. */
export const nextSort = (current: TableSort, key: SortKey): TableSort =>
  current.key === key ? { key, descending: !current.descending } : { key, descending: key !== 'rank' && key !== 'team' };

/**
 * Sorts rows that arrive in standings order. The record column follows the standings, so its tiebreakers match the
 * rank. Equal values keep their standings order, and missing values go last in both directions.
 */
export function sortTable<T extends { manager: string; points: number | null; allPlay?: AllPlayRecord }>(rows: T[], { key, descending }: TableSort): T[] {
  // Rank 1 is the best record, so rank up and record down are the same order.
  if (key === 'rank' || key === 'record') return (key === 'record') === descending ? rows.slice() : rows.slice().reverse();
  const flip = descending ? -1 : 1;
  if (key === 'team') return rows.slice().sort((a, b) => flip * a.manager.localeCompare(b.manager, 'en', { sensitivity: 'base' }));
  const value = (row: T) => key === 'points' ? row.points : row.allPlay ? row.allPlay.wins + row.allPlay.ties / 2 : null;
  return rows.slice().sort((a, b) => {
    const left = value(a), right = value(b);
    if (left == null || right == null) return Number(left == null) - Number(right == null);
    return flip * (left - right);
  });
}
