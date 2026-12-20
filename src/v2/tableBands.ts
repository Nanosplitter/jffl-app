import { buildCup, DEMOTION_RANK, PLAYOFF_RANK, PROMOTION_RANK, type SummaryMap } from '../competitions.ts';
import type { LeagueSlug, LeagueSummary, Team } from '../types.ts';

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
